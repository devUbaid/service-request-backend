import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { users } from '../src/database/schema';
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

describe('Nearby provider discovery', () => {
  let app: INestApplication;
  let customer: Actor;
  let providers: Actor[];
  let id: string;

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
    id = await createRequest(customer);
  });

  // 0.01 degree of latitude is about 1.11 km.
  const place = (provider: Actor, latOffset: number) =>
    provider
      .patch('/providers/me/location')
      .send({ lat: trip.pickup.lat + latOffset, lng: trip.pickup.lng })
      .expect(200);

  const nearby = async (query = '') => {
    const res = await customer.get(`/requests/${id}/nearby-providers${query}`).expect(200);
    return res.body as { providerId: string; distanceKm: number }[];
  };

  it('lists providers nearest first, with distance only', async () => {
    const [near, far, samePoint] = providers;
    await place(near, 0.01);
    await place(far, 0.05);
    await place(samePoint, 0);

    expect(await nearby()).toEqual([
      { providerId: samePoint.id, distanceKm: 0 },
      { providerId: near.id, distanceKm: 1.1 },
      { providerId: far.id, distanceKm: 5.6 },
    ]);
  });

  it('respects the search radius and limit', async () => {
    const [near, mid, outside] = providers;
    await place(near, 0.01);
    await place(mid, 0.05);
    await place(outside, 0.2); // about 22 km

    expect((await nearby()).map((p) => p.providerId)).toEqual([near.id, mid.id]);
    expect((await nearby('?radiusKm=2')).map((p) => p.providerId)).toEqual([near.id]);
    expect(await nearby('?radiusKm=30')).toHaveLength(3);
    expect(await nearby('?radiusKm=30&limit=1')).toHaveLength(1);
  });

  it('leaves out unavailable, busy and unlocated providers', async () => {
    const [unavailable, busy, unlocated] = providers;
    await place(unavailable, 0.01);
    await place(busy, 0.01);
    await unavailable.patch('/providers/me/availability').send({ isAvailable: false }).expect(200);
    const other = await createRequest(customer);
    await busy.post(`/requests/${other}/accept`).expect(200);

    expect(await nearby()).toEqual([]);

    // Free again after completing.
    await busy.post(`/requests/${other}/complete`).expect(200);
    expect((await nearby()).map((p) => p.providerId)).toEqual([busy.id]);
    expect(unlocated.id).toBeDefined();
  });

  it('is only for the owner of a pending request', async () => {
    const otherCustomer = await actor(app, 'customer2@example.com');
    await otherCustomer.get(`/requests/${id}/nearby-providers`).expect(404);
    await providers[0].get(`/requests/${id}/nearby-providers`).expect(403);

    await providers[0].post(`/requests/${id}/accept`).expect(200);
    await customer.get(`/requests/${id}/nearby-providers`).expect(409);
  });

  it('validates location and search input', async () => {
    const [provider] = providers;
    const location = (body: object) => provider.patch('/providers/me/location').send(body);

    await location({ lat: 91, lng: 0 }).expect(400);
    await location({ lat: 10 }).expect(400);
    await location({ lat: '10', lng: '10' }).expect(400);
    await customer.patch('/providers/me/location').send(trip.pickup).expect(403);
    await customer.get(`/requests/${id}/nearby-providers?radiusKm=500`).expect(400);
    await customer.get(`/requests/${id}/nearby-providers?limit=0`).expect(400);
  });

  it('rejects a bad location in the database itself', async () => {
    const set = (userId: string, values: { locationLat?: number; locationLng?: number }) =>
      database(app).update(users).set(values).where(eq(users.id, userId));
    const constraint = { cause: { constraint: 'users_valid_location' } };

    await expect(set(providers[0].id, { locationLat: 10 })).rejects.toMatchObject(constraint);
    await expect(set(customer.id, { locationLat: 10, locationLng: 10 })).rejects.toMatchObject(
      constraint,
    );
  });
});
