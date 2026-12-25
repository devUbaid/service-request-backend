import { INestApplication } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { Client } from 'pg';
import { isUniqueViolation } from '../src/common/db-errors';
import { serviceRequests } from '../src/database/schema';
import {
  Actor,
  actor,
  availableProvider,
  createApp,
  createRequest,
  database,
  resetDatabase,
  trip,
} from './helpers';

describe('Concurrent accepts (real PostgreSQL)', () => {
  let app: INestApplication;
  let customer: Actor;
  let providers: Actor[];

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDatabase(app);
    customer = await actor(app, 'customer1@example.com');
    providers = await Promise.all(
      [1, 2, 3].map((n) => availableProvider(app, `provider${n}@example.com`)),
    );
  });

  const rowsFor = (id: string) =>
    database(app).select().from(serviceRequests).where(eq(serviceRequests.id, id));

  const activeFor = (providerId: string) =>
    database(app)
      .select()
      .from(serviceRequests)
      .where(
        and(eq(serviceRequests.providerId, providerId), eq(serviceRequests.status, 'ACCEPTED')),
      );

  const statuses = (responses: { status: number }[]) => responses.map((r) => r.status).sort();

  // Lock the row, so both calls run at the same time.
  async function collide<T>(requestId: string, calls: (() => PromiseLike<T>)[]): Promise<T[]> {
    const connectionString = process.env.TEST_DATABASE_URL;
    const blocker = new Client({ connectionString });
    const observer = new Client({ connectionString });
    await Promise.all([blocker.connect(), observer.connect()]);
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM service_requests WHERE id = $1 FOR UPDATE', [requestId]);
      const results = Promise.all(calls.map((call) => call()));

      const deadline = Date.now() + 10_000;
      for (;;) {
        const { rows } = await observer.query(
          `SELECT count(*)::int AS waiting FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (rows[0].waiting === calls.length) break;
        if (Date.now() > deadline) throw new Error('calls never blocked on the row lock');
        await new Promise((resolve) => setTimeout(resolve, 20));
      }

      await blocker.query('COMMIT');
      return await results;
    } finally {
      await Promise.all([blocker.end(), observer.end()]);
    }
  }

  it('gives a request to exactly one of two simultaneous providers', async () => {
    const id = await createRequest(customer);
    const [a, b] = providers;

    const responses = await collide(id, [
      () => a.post(`/requests/${id}/accept`),
      () => b.post(`/requests/${id}/accept`),
    ]);

    expect(statuses(responses)).toEqual([200, 409]);
    const winner = responses[0].status === 200 ? a : b;
    expect(await rowsFor(id)).toEqual([
      expect.objectContaining({ status: 'ACCEPTED', providerId: winner.id }),
    ]);
  });

  it('stays correct over repeated three-way races', async () => {
    for (let round = 0; round < 10; round++) {
      const id = await createRequest(customer);
      const responses = await Promise.all(providers.map((p) => p.post(`/requests/${id}/accept`)));

      expect(statuses(responses)).toEqual([200, 409, 409]);
      const winner = providers[responses.findIndex((r) => r.status === 200)];
      await winner.post(`/requests/${id}/complete`).expect(200);
    }
  });

  it('never gives one provider two active requests, even concurrently', async () => {
    const [provider] = providers;
    for (let round = 0; round < 10; round++) {
      const ids = [await createRequest(customer), await createRequest(customer)];
      const responses = await Promise.all(ids.map((id) => provider.post(`/requests/${id}/accept`)));

      expect(statuses(responses)).toEqual([200, 409]);
      const active = await activeFor(provider.id);
      expect(active).toHaveLength(1);
      await provider.post(`/requests/${active[0].id}/complete`).expect(200);
    }
  });

  it('rejects a second request while one is active', async () => {
    const [provider] = providers;
    const first = await createRequest(customer);
    const second = await createRequest(customer);
    await provider.post(`/requests/${first}/accept`).expect(200);

    const res = await provider.post(`/requests/${second}/accept`).expect(409);
    expect(res.body.message).toBe('You already have an active request');
    expect(await rowsFor(second)).toEqual([
      expect.objectContaining({ status: 'PENDING', providerId: null }),
    ]);
  });

  it('treats repeated acceptance as a single accept', async () => {
    const [provider] = providers;
    const id = await createRequest(customer);

    const responses = await Promise.all(
      Array.from({ length: 5 }, () => provider.post(`/requests/${id}/accept`)),
    );

    expect(statuses(responses)).toEqual([200, 200, 200, 200, 200]);
    expect(new Set(responses.map((r) => r.body.updatedAt)).size).toBe(1);
    expect(await activeFor(provider.id)).toHaveLength(1);

    // Accepting again still works when unavailable.
    await provider.patch('/providers/me/availability').send({ isAvailable: false }).expect(200);
    await provider.post(`/requests/${id}/accept`).expect(200);
  });

  it('lets only one of a simultaneous cancel and accept succeed', async () => {
    const id = await createRequest(customer);
    const [provider] = providers;

    const responses = await collide(id, [
      () => customer.post(`/requests/${id}/cancel`),
      () => provider.post(`/requests/${id}/accept`),
    ]);

    expect(statuses(responses)).toEqual([200, 409]);
    const [row] = await rowsFor(id);
    expect([row.status, row.providerId]).toEqual(
      responses[0].status === 200 ? ['CANCELLED', null] : ['ACCEPTED', provider.id],
    );
  });

  describe('database constraints, bypassing the application', () => {
    const coordinates = () => ({
      customerId: customer.id,
      pickupLat: trip.pickup.lat,
      pickupLng: trip.pickup.lng,
      destinationLat: trip.destination.lat,
      destinationLng: trip.destination.lng,
    });
    const insert = (values: Partial<typeof serviceRequests.$inferInsert>) =>
      database(app)
        .insert(serviceRequests)
        .values({ ...coordinates(), ...values });

    it('rejects a second active request for a provider', async () => {
      const row = { status: 'ACCEPTED' as const, providerId: providers[0].id };
      await insert(row);
      const error = await insert(row).then(
        () => null,
        (e: unknown) => e,
      );
      expect(isUniqueViolation(error, 'one_active_request_per_provider')).toBe(true);
    });

    it.each([
      ['ACCEPTED without a provider', { status: 'ACCEPTED' as const }, 'provider_matches_status'],
      ['an impossible coordinate', { pickupLat: 200 }, 'pickup_in_range'],
    ])('rejects %s', async (_name, values, constraint) => {
      await expect(insert(values)).rejects.toMatchObject({ cause: { constraint } });
    });

    const insertRow = async (values: Partial<typeof serviceRequests.$inferInsert>) => {
      const [row] = await insert(values).returning();
      return row;
    };
    const update = (id: string, values: Partial<typeof serviceRequests.$inferInsert>) =>
      database(app).update(serviceRequests).set(values).where(eq(serviceRequests.id, id));

    it('rejects replacing the provider of an accepted request', async () => {
      const [first, second] = providers;
      const { id } = await insertRow({ status: 'ACCEPTED', providerId: first.id });

      await expect(update(id, { providerId: second.id })).rejects.toMatchObject({
        cause: { constraint: 'request_provider_is_final' },
      });
      expect(await rowsFor(id)).toEqual([expect.objectContaining({ providerId: first.id })]);
    });

    it('rejects moving a request to another customer', async () => {
      const other = await actor(app, 'customer2@example.com');
      const { id } = await insertRow({});

      await expect(update(id, { customerId: other.id })).rejects.toMatchObject({
        cause: { constraint: 'request_customer_is_final' },
      });
    });

    it.each([
      ['PENDING', 'COMPLETED'],
      ['ACCEPTED', 'PENDING'],
      ['ACCEPTED', 'CANCELLED'],
      ['COMPLETED', 'ACCEPTED'],
      ['CANCELLED', 'PENDING'],
    ] as const)('rejects a status change from %s to %s', async (from, to) => {
      const provider = providers[0].id;
      const providerFor = (status: string) =>
        status === 'ACCEPTED' || status === 'COMPLETED' ? provider : null;
      const { id } = await insertRow({ status: from, providerId: providerFor(from) });

      await expect(update(id, { status: to, providerId: providerFor(to) })).rejects.toMatchObject({
        cause: { constraint: 'request_status_transition' },
      });
    });
  });
});
