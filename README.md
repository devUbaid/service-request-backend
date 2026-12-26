# Service Request Backend

Customers create service requests. Available providers accept and complete them.

**Tech:** NestJS 11, TypeScript, PostgreSQL 16, Drizzle ORM, JWT, Pino, Jest and Supertest.

## Setup

You need Node.js 22+ and PostgreSQL 16 (local or Docker).

```bash
npm ci
cp .env.example .env
```

Fill the empty values in `.env`. `JWT_SECRET` needs at least 32 characters and `SEED_PASSWORD` at
least 8. Keep `NODE_ENV=development`.

Create the databases in one of these ways.

**Local PostgreSQL** (run in `psql` as admin):

```sql
CREATE ROLE sr_app LOGIN PASSWORD 'your-password';
CREATE DATABASE service_requests OWNER sr_app;
REVOKE CONNECT ON DATABASE service_requests FROM PUBLIC;
COMMENT ON DATABASE service_requests IS 'service-requests:development';

CREATE ROLE sr_test LOGIN PASSWORD 'your-test-password';
CREATE DATABASE service_requests_test OWNER sr_test;
COMMENT ON DATABASE service_requests_test IS 'service-requests:test';
```

**Docker:** set `POSTGRES_PASSWORD` and `TEST_DB_PASSWORD` in `.env`. Use the first in `DATABASE_URL`
and the second in `TEST_DATABASE_URL`, change the test URL port to `5433`, then run
`docker compose up -d --wait`.

If you set up this project before, follow [Updating an older setup](#updating-an-older-setup) first.

Then run:

```bash
npm run db:migrate
npm run db:seed
npm run start:dev
```

The app runs on http://localhost:3000.

## Updating an older setup

Your development data is kept. Only the test database is replaced, and it holds only test data.

In `.env`, add `NODE_ENV=development` and change `TEST_DATABASE_URL` to use the `sr_test` user (see
`.env.example`).

**Local PostgreSQL** (run in `psql` as admin):

```sql
-- Development database: settings only, no data is changed.
COMMENT ON DATABASE service_requests IS 'service-requests:development';
REVOKE CONNECT ON DATABASE service_requests FROM PUBLIC;

-- Test database: deleted and created again.
DROP DATABASE service_requests_test;
CREATE ROLE sr_test LOGIN PASSWORD 'your-test-password';
CREATE DATABASE service_requests_test OWNER sr_test;
COMMENT ON DATABASE service_requests_test IS 'service-requests:test';
```

**Docker:** also add `TEST_DB_PASSWORD` to `.env`. These commands replace only the `db-test` container
and its data, then mark the development database:

```bash
docker compose rm --stop --force --volumes db-test
docker compose up -d --wait
docker compose exec db psql -U sr_app -d service_requests -c "COMMENT ON DATABASE service_requests IS 'service-requests:development'" -c "REVOKE CONNECT ON DATABASE service_requests FROM PUBLIC"
```

## Test users

The password is the `SEED_PASSWORD` from your `.env`.

- Customers: `customer1@example.com`, `customer2@example.com`
- Providers: `provider1@example.com`, `provider2@example.com`, `provider3@example.com`

Providers are unavailable at the start.

`npm run db:seed` works only when `NODE_ENV` is `development` (seeds `DATABASE_URL`) or `test` (seeds
`TEST_DATABASE_URL`). It is blocked in every other case.

## API

| Method | Endpoint | Used by |
|---|---|---|
| POST | `/auth/login` | anyone |
| PATCH | `/providers/me/availability` | provider |
| PATCH | `/providers/me/location` | provider |
| POST | `/requests` | customer |
| GET | `/requests`, `/requests/:id` | customer, provider |
| GET | `/requests/:id/nearby-providers` | request owner |
| POST | `/requests/:id/accept` | provider |
| POST | `/requests/:id/complete` | assigned provider |
| POST | `/requests/:id/cancel` | request owner |
| GET | `/health` | anyone |

Test in Swagger at http://localhost:3000/docs. Log in, click **Authorize** and paste the token.

1. Log in as a provider and set yourself available.
2. Log in as a customer and create a request.
3. Switch back to the provider token, then accept and complete the request.

## Nearby providers

A provider saves their location, and the customer can then list providers near the pickup point of a
pending request.

Only available providers with no active request are listed, nearest first. The default radius is 10 km
and the maximum is 50 km. The customer sees the distance, not the provider's location.

## Logging

Logs are JSON with a request id (`x-request-id`). Passwords and tokens are never logged. Set
`LOG_LEVEL` in `.env` to change the level.

## Request status flow

<img src="docs/request-status.png" width="640" alt="Request status flow: PENDING to ACCEPTED to COMPLETED, or PENDING to CANCELLED">

## How to stop duplicate accepts

<img src="docs/duplicate-check.png" width="640" alt="Checks done when a provider accepts a request, with the status code for each result">

- **Lock:** two calls from the same provider run one by one.
- **Update only if PENDING:** if two providers accept together, only one succeeds.
- **Unique index:** a provider can have only one active request.
- **Constraints and trigger:** the database blocks wrong status changes and changing the provider.

## Design decisions

- **PostgreSQL does the locking, no Redis:** one database is enough to guarantee a single winner.
- **Conditional update, not serializable transactions:** simpler, and no retry logic is needed.
- **Constraints and trigger:** data stays correct even if the code has a bug.
- **Drizzle ORM:** queries stay close to SQL, so locks and conditions are easy to see.
- **Distance in plain SQL (haversine):** no PostGIS needed for this size.
- **One application, not microservices:** enough for this size.

## Tests

```bash
npm test
```

Tests run on the real test database. **All data in it is deleted on every run.**

Before anything is deleted, all of these are checked:

- `NODE_ENV` is `test`.
- `TEST_DATABASE_URL` is a local server, has a port, ends with `_test` and has no extra parameters.
- Its database and user are different from the ones in `DATABASE_URL`.
- The connected database is the expected one and is marked `service-requests:test`.
- The user is not a superuser and cannot connect to the development database.

They cover creating and accepting a request, two providers accepting together, one active request per
provider, access by other users, wrong status changes, nearby providers and logging.

## Assumptions

- A provider who becomes unavailable can still complete the current request.
- Only available providers can see pending requests.
- An accepted request can only be completed.
- Other users' requests return `404`. An already taken request returns `409`.

## Limitations

- No signup, password reset, refresh token or logout.
- Login rate limit is per IP and kept in memory.
- For production: protect `/docs`, give the database user fewer permissions, and hide the exact
  location until a request is accepted.
- Nearby search checks every available provider. PostGIS with an index would be needed at large scale.
- A saved location never expires.
- Redis and WebSockets are not added.

## AI Tools Usage Disclosure

ChatGPT was used as a supporting tool for planning, speeding up development, improving code quality, and assisting with testing.
