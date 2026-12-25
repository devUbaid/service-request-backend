import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', ['CUSTOMER', 'PROVIDER']);
export const requestStatus = pgEnum('request_status', [
  'PENDING',
  'ACCEPTED',
  'COMPLETED',
  'CANCELLED',
]);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    role: userRole('role').notNull(),
    isAvailable: boolean('is_available').notNull().default(false),
    locationLat: doublePrecision('location_lat'),
    locationLng: doublePrecision('location_lng'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'users_only_providers_available',
      sql`${t.role} = 'PROVIDER' OR ${t.isAvailable} = false`,
    ),
    // Location is either empty, or a valid point on a provider.
    check(
      'users_valid_location',
      sql`(${t.locationLat} IS NULL AND ${t.locationLng} IS NULL)
        OR (${t.role} = 'PROVIDER'
          AND ${t.locationLat} IS NOT NULL AND ${t.locationLng} IS NOT NULL
          AND ${t.locationLat} BETWEEN -90 AND 90 AND ${t.locationLng} BETWEEN -180 AND 180)`,
    ),
  ],
);

// Update rules are in drizzle/0001_request_guard.sql
export const serviceRequests = pgTable(
  'service_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => users.id),
    providerId: uuid('provider_id').references(() => users.id),
    pickupLat: doublePrecision('pickup_lat').notNull(),
    pickupLng: doublePrecision('pickup_lng').notNull(),
    destinationLat: doublePrecision('destination_lat').notNull(),
    destinationLng: doublePrecision('destination_lng').notNull(),
    status: requestStatus('status').notNull().default('PENDING'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Only one active request per provider.
    uniqueIndex('one_active_request_per_provider')
      .on(t.providerId)
      .where(sql`${t.status} = 'ACCEPTED'`),
    check(
      'provider_matches_status',
      sql`(${t.status} IN ('PENDING', 'CANCELLED') AND ${t.providerId} IS NULL)
        OR (${t.status} IN ('ACCEPTED', 'COMPLETED') AND ${t.providerId} IS NOT NULL)`,
    ),
    check(
      'pickup_in_range',
      sql`${t.pickupLat} BETWEEN -90 AND 90 AND ${t.pickupLng} BETWEEN -180 AND 180`,
    ),
    check(
      'destination_in_range',
      sql`${t.destinationLat} BETWEEN -90 AND 90 AND ${t.destinationLng} BETWEEN -180 AND 180`,
    ),
    index('service_requests_status_idx').on(t.status),
    index('service_requests_customer_idx').on(t.customerId),
    index('service_requests_provider_idx').on(t.providerId),
  ],
);

export type UserRole = (typeof userRole.enumValues)[number];
export type RequestStatus = (typeof requestStatus.enumValues)[number];
export type ServiceRequest = typeof serviceRequests.$inferSelect;
