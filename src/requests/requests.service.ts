import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, or, sql, SQL } from 'drizzle-orm';
import type { AuthUser } from '../common/auth-user';
import { isUniqueViolation } from '../common/db-errors';
import { Database, DRIZZLE } from '../database/database.module';
import { ServiceRequest, serviceRequests, users } from '../database/schema';
import type { NearbyQueryDto } from '../providers/dto/nearby-providers.dto';
import { ProvidersService } from '../providers/providers.service';
import type { CreateRequestDto } from './dto/create-request.dto';
import type { ListRequestsDto } from './dto/list-requests.dto';

// PENDING -> ACCEPTED -> COMPLETED, or PENDING -> CANCELLED.
// We update only from the expected status, so only one call wins.
@Injectable()
export class RequestsService {
  private readonly logger = new Logger(RequestsService.name);

  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    private readonly providers: ProvidersService,
  ) {}

  async create(customerId: string, dto: CreateRequestDto) {
    const [request] = await this.db
      .insert(serviceRequests)
      .values({
        customerId,
        pickupLat: dto.pickup.lat,
        pickupLng: dto.pickup.lng,
        destinationLat: dto.destination.lat,
        destinationLng: dto.destination.lng,
      })
      .returning();
    this.logEvent('Request created', request.id, customerId);
    return request;
  }

  async findNearbyProviders(user: AuthUser, requestId: string, query: NearbyQueryDto) {
    const request = await this.findOne(user, requestId);
    if (request.status !== 'PENDING') {
      throw new ConflictException('Request is no longer pending');
    }
    return this.providers.findNearby({ lat: request.pickupLat, lng: request.pickupLng }, query);
  }

  async list(user: AuthUser, { status, limit, offset }: ListRequestsDto) {
    return this.db
      .select()
      .from(serviceRequests)
      .where(
        and(await this.visibleTo(user), status ? eq(serviceRequests.status, status) : undefined),
      )
      .orderBy(desc(serviceRequests.createdAt), desc(serviceRequests.id))
      .limit(limit)
      .offset(offset);
  }

  async findOne(user: AuthUser, requestId: string): Promise<ServiceRequest> {
    const [request] = await this.db
      .select()
      .from(serviceRequests)
      .where(and(eq(serviceRequests.id, requestId), await this.visibleTo(user)));

    // Return 404, so others cannot know it exists.
    if (!request) throw new NotFoundException('Request not found');
    return request;
  }

  // Lock the provider, then accept only if still PENDING.
  // Unique index stops a second active request.
  async accept(providerId: string, requestId: string): Promise<ServiceRequest> {
    let isNew = false;
    try {
      const result = await this.db.transaction(async (tx) => {
        const [provider] = await tx
          .select({ isAvailable: users.isAvailable })
          .from(users)
          .where(and(eq(users.id, providerId), eq(users.role, 'PROVIDER')))
          .for('update');
        if (!provider) throw new NotFoundException('Provider not found');

        const [existing] = await tx
          .select()
          .from(serviceRequests)
          .where(eq(serviceRequests.id, requestId));
        if (!existing) throw new NotFoundException('Request not found');

        // Accepting again returns the same result.
        if (existing.status === 'ACCEPTED' && existing.providerId === providerId) return existing;

        if (!provider.isAvailable) {
          throw new ConflictException('Set yourself available before accepting requests');
        }

        const [accepted] = await tx
          .update(serviceRequests)
          .set({ providerId, status: 'ACCEPTED', updatedAt: sql`now()` })
          .where(and(eq(serviceRequests.id, requestId), eq(serviceRequests.status, 'PENDING')))
          .returning();
        if (!accepted) throw new ConflictException('Request is no longer pending');
        isNew = true;
        return accepted;
      });
      // Log after commit, and only the first time.
      if (isNew) this.logEvent('Request accepted', requestId, providerId);
      return result;
    } catch (error) {
      if (isUniqueViolation(error, 'one_active_request_per_provider')) {
        throw new ConflictException('You already have an active request');
      }
      throw error;
    }
  }

  async complete(user: AuthUser, requestId: string): Promise<ServiceRequest> {
    const [completed] = await this.db
      .update(serviceRequests)
      .set({ status: 'COMPLETED', updatedAt: sql`now()` })
      .where(
        and(
          eq(serviceRequests.id, requestId),
          eq(serviceRequests.providerId, user.id),
          eq(serviceRequests.status, 'ACCEPTED'),
        ),
      )
      .returning();
    if (!completed) return this.rejectTransition(user, requestId, 'completed');
    this.logEvent('Request completed', requestId, user.id);
    return completed;
  }

  async cancel(user: AuthUser, requestId: string): Promise<ServiceRequest> {
    const [cancelled] = await this.db
      .update(serviceRequests)
      .set({ status: 'CANCELLED', updatedAt: sql`now()` })
      .where(
        and(
          eq(serviceRequests.id, requestId),
          eq(serviceRequests.customerId, user.id),
          eq(serviceRequests.status, 'PENDING'),
        ),
      )
      .returning();
    if (!cancelled) return this.rejectTransition(user, requestId, 'cancelled');
    this.logEvent('Request cancelled', requestId, user.id);
    return cancelled;
  }

  private logEvent(msg: string, serviceRequestId: string, userId: string) {
    this.logger.log({ msg, serviceRequestId, userId });
  }

  // Nothing updated, so return 404 or 409.
  private async rejectTransition(user: AuthUser, requestId: string, verb: string): Promise<never> {
    const request = await this.findOne(user, requestId);
    throw new ConflictException(`Request is ${request.status} and cannot be ${verb}`);
  }

  // Customer sees own requests.
  // Provider sees assigned requests, and pending ones if available.
  private async visibleTo(user: AuthUser): Promise<SQL | undefined> {
    if (user.role === 'CUSTOMER') return eq(serviceRequests.customerId, user.id);

    const [provider] = await this.db
      .select({ isAvailable: users.isAvailable })
      .from(users)
      .where(eq(users.id, user.id));
    const assigned = eq(serviceRequests.providerId, user.id);
    return provider?.isAvailable ? or(assigned, eq(serviceRequests.status, 'PENDING')) : assigned;
  }
}
