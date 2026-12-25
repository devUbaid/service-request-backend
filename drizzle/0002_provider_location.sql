ALTER TABLE "users" ADD COLUMN "location_lat" double precision;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "location_lng" double precision;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_valid_location" CHECK (("users"."location_lat" IS NULL AND "users"."location_lng" IS NULL)
        OR ("users"."role" = 'PROVIDER'
          AND "users"."location_lat" IS NOT NULL AND "users"."location_lng" IS NOT NULL
          AND "users"."location_lat" BETWEEN -90 AND 90 AND "users"."location_lng" BETWEEN -180 AND 180));