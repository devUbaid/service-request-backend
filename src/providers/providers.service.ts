import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, isNotNull, lte, notExists, sql } from 'drizzle-orm';
import type { CoordinatesDto } from '../common/dto/coordinates.dto';
import { Database, DRIZZLE } from '../database/database.module';
import { serviceRequests, users } from '../database/schema';
import type { NearbyProviderDto, NearbyQueryDto } from './dto/nearby-providers.dto';

@Injectable()
export class ProvidersService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  // Waits if the provider is accepting a request right now.
  async setAvailability(providerId: string, isAvailable: boolean) {
    const [provider] = await this.db
      .update(users)
      .set({ isAvailable })
      .where(and(eq(users.id, providerId), eq(users.role, 'PROVIDER')))
      .returning({ id: users.id, isAvailable: users.isAvailable });

    if (!provider) throw new NotFoundException('Provider not found');
    return provider;
  }

  async setLocation(providerId: string, { lat, lng }: CoordinatesDto): Promise<CoordinatesDto> {
    const [provider] = await this.db
      .update(users)
      .set({ locationLat: lat, locationLng: lng })
      .where(and(eq(users.id, providerId), eq(users.role, 'PROVIDER')))
      .returning({ id: users.id });

    if (!provider) throw new NotFoundException('Provider not found');
    return { lat, lng };
  }

  // Available providers with no active request, nearest first.
  async findNearby(
    point: CoordinatesDto,
    { radiusKm, limit }: NearbyQueryDto,
  ): Promise<NearbyProviderDto[]> {
    // Haversine formula, 6371 is the earth radius in km.
    const distance = sql<number>`6371 * 2 * asin(sqrt(least(1,
      power(sin(radians(${users.locationLat} - ${point.lat}) / 2), 2) +
      cos(radians(${point.lat})) * cos(radians(${users.locationLat})) *
      power(sin(radians(${users.locationLng} - ${point.lng}) / 2), 2))))`;

    const active = this.db
      .select({ id: serviceRequests.id })
      .from(serviceRequests)
      .where(and(eq(serviceRequests.providerId, users.id), eq(serviceRequests.status, 'ACCEPTED')));

    const rows = await this.db
      .select({ providerId: users.id, distanceKm: distance })
      .from(users)
      .where(
        and(
          eq(users.role, 'PROVIDER'),
          eq(users.isAvailable, true),
          isNotNull(users.locationLat),
          notExists(active),
          lte(distance, radiusKm),
        ),
      )
      .orderBy(asc(distance), asc(users.id))
      .limit(limit);

    return rows.map((row) => ({
      providerId: row.providerId,
      distanceKm: Math.round(Number(row.distanceKm) * 10) / 10,
    }));
  }
}
