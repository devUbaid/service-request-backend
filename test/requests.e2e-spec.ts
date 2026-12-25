import { INestApplication } from '@nestjs/common';
import {
  Actor,
  actor,
  availableProvider,
  createApp,
  createRequest,
  resetDatabase,
  trip,
} from './helpers';

describe('Request creation, acceptance and lifecycle', () => {
  let app: INestApplication;
  let customer: Actor;
  let provider: Actor;

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDatabase(app);
    customer = await actor(app, 'customer1@example.com');
    provider = await availableProvider(app, 'provider1@example.com');
  });

  it('creates a request, accepts it and completes it', async () => {
    const created = await customer.post('/requests').send(trip).expect(201);
    expect(created.body).toMatchObject({
      customerId: customer.id,
      providerId: null,
      status: 'PENDING',
      ...trip,
    });
    expect(created.body.id).toEqual(expect.any(String));
    expect(created.body.createdAt).toEqual(expect.any(String));
    expect(created.body.updatedAt).toEqual(expect.any(String));

    const accepted = await provider.post(`/requests/${created.body.id}/accept`).expect(200);
    expect(accepted.body).toMatchObject({ status: 'ACCEPTED', providerId: provider.id });
    expect(Date.parse(accepted.body.updatedAt)).toBeGreaterThan(Date.parse(created.body.updatedAt));

    const completed = await provider.post(`/requests/${created.body.id}/complete`).expect(200);
    expect(completed.body).toMatchObject({ status: 'COMPLETED', providerId: provider.id });
  });

  it('lets the customer cancel a pending request', async () => {
    const id = await createRequest(customer);
    const res = await customer.post(`/requests/${id}/cancel`).expect(200);
    expect(res.body).toMatchObject({ status: 'CANCELLED', providerId: null });
  });

  it('frees the provider for new work after completion', async () => {
    const first = await createRequest(customer);
    const second = await createRequest(customer);
    await provider.post(`/requests/${first}/accept`).expect(200);
    await provider.post(`/requests/${first}/complete`).expect(200);
    await provider.post(`/requests/${second}/accept`).expect(200);
  });

  describe('invalid status transitions', () => {
    let id: string;
    beforeEach(async () => {
      id = await createRequest(customer);
    });

    it('cannot complete a pending request', async () => {
      const res = await provider.post(`/requests/${id}/complete`).expect(409);
      expect(res.body.message).toBe('Request is PENDING and cannot be completed');
    });

    it('cannot cancel an accepted request', async () => {
      await provider.post(`/requests/${id}/accept`).expect(200);
      await customer.post(`/requests/${id}/cancel`).expect(409);
    });

    it('cannot change a completed request', async () => {
      await provider.post(`/requests/${id}/accept`).expect(200);
      await provider.post(`/requests/${id}/complete`).expect(200);
      await provider.post(`/requests/${id}/complete`).expect(409);
      await provider.post(`/requests/${id}/accept`).expect(409);
      await customer.post(`/requests/${id}/cancel`).expect(409);
    });

    it('cannot change a cancelled request', async () => {
      await customer.post(`/requests/${id}/cancel`).expect(200);
      await customer.post(`/requests/${id}/cancel`).expect(409);
      await provider.post(`/requests/${id}/accept`).expect(409);
    });
  });

  describe('input validation', () => {
    it.each([
      ['missing destination', { pickup: trip.pickup }],
      ['latitude out of range', { ...trip, pickup: { lat: 91, lng: 0 } }],
      ['longitude out of range', { ...trip, destination: { lat: 0, lng: -181 } }],
      ['coordinate sent as text', { ...trip, pickup: { lat: '17.3', lng: 76.8 } }],
      ['coordinates as an array', { ...trip, pickup: [trip.pickup] }],
      ['client-chosen status', { ...trip, status: 'COMPLETED' }],
      ['client-chosen customer', { ...trip, customerId: '00000000-0000-4000-8000-000000000000' }],
    ])('rejects %s', async (_name, body) => {
      await customer.post('/requests').send(body).expect(400);
    });

    it('rejects malformed JSON, ids, filters and availability', async () => {
      await customer.post('/requests').type('json').send('{"pickup":').expect(400);
      await provider.post('/requests/not-a-uuid/accept').expect(400);
      await customer.get('/requests?status=DONE').expect(400);
      await customer.get('/requests?limit=1000').expect(400);
      await provider.patch('/providers/me/availability').send({ isAvailable: 'yes' }).expect(400);
    });

    it('returns 404 for a request that does not exist', async () => {
      await provider.post('/requests/00000000-0000-4000-8000-000000000000/accept').expect(404);
    });

    it('uses one error shape', async () => {
      const res = await customer.get('/requests/not-a-uuid').expect(400);
      expect(res.body).toEqual({
        statusCode: 400,
        error: 'Bad Request',
        message: expect.any(String),
        path: '/requests/not-a-uuid',
        timestamp: expect.any(String),
      });
    });
  });
});
