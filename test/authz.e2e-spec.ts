import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  Actor,
  actor,
  availableProvider,
  createApp,
  createRequest,
  http,
  resetDatabase,
  trip,
} from './helpers';

describe('Authentication and authorization', () => {
  let app: INestApplication;
  let customer: Actor;
  let otherCustomer: Actor;
  let provider: Actor;
  let otherProvider: Actor;
  let id: string;

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(() => app.close());

  beforeEach(async () => {
    await resetDatabase(app);
    customer = await actor(app, 'customer1@example.com');
    otherCustomer = await actor(app, 'customer2@example.com');
    provider = await availableProvider(app, 'provider1@example.com');
    otherProvider = await availableProvider(app, 'provider2@example.com');
    id = await createRequest(customer);
  });

  const unknownId = '00000000-0000-4000-8000-000000000000';

  it.each([
    ['post', '/requests'],
    ['get', '/requests'],
    ['get', `/requests/${unknownId}`],
    ['post', `/requests/${unknownId}/accept`],
    ['post', `/requests/${unknownId}/complete`],
    ['post', `/requests/${unknownId}/cancel`],
    ['patch', '/providers/me/availability'],
  ] as const)('requires a token: %s %s', async (method, path) => {
    await http(app)[method](path).expect(401);
  });

  it('rejects forged and expired tokens', async () => {
    const jwt = new JwtService();
    const payload = { sub: customer.id, role: 'CUSTOMER' };
    const forged = jwt.sign(payload, { secret: 'x'.repeat(40) });
    const expired = jwt.sign(
      { ...payload, exp: Math.floor(Date.now() / 1000) - 60 },
      { secret: process.env.JWT_SECRET },
    );

    for (const token of [forged, expired, 'garbage']) {
      await http(app).get('/requests').set('Authorization', `Bearer ${token}`).expect(401);
    }
  });

  it('enforces roles', async () => {
    await customer.post(`/requests/${id}/accept`).expect(403);
    await customer.post(`/requests/${id}/complete`).expect(403);
    await customer.patch('/providers/me/availability').send({ isAvailable: true }).expect(403);
    await provider.post('/requests').send(trip).expect(403);
    await provider.post(`/requests/${id}/cancel`).expect(403);
  });

  it("hides another customer's request", async () => {
    await otherCustomer.get(`/requests/${id}`).expect(404);
    await otherCustomer.post(`/requests/${id}/cancel`).expect(404);
    const list = await otherCustomer.get('/requests').expect(200);
    expect(list.body).toEqual([]);
    await customer.get(`/requests/${id}`).expect(200);
  });

  it("hides another provider's assigned request and protects it", async () => {
    await provider.post(`/requests/${id}/accept`).expect(200);

    await otherProvider.get(`/requests/${id}`).expect(404);
    await otherProvider.post(`/requests/${id}/complete`).expect(404);
    const list = await otherProvider.get('/requests').expect(200);
    expect(list.body).toEqual([]);

    const own = await provider.get('/requests').expect(200);
    expect(own.body).toEqual([expect.objectContaining({ id, customerId: customer.id })]);
  });

  it('does not reveal the customer to providers browsing open requests', async () => {
    const list = await provider.get('/requests?status=PENDING').expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).not.toHaveProperty('customerId');
  });

  it('shows no open work to, and accepts none from, an unavailable provider', async () => {
    await provider.patch('/providers/me/availability').send({ isAvailable: false }).expect(200);

    const list = await provider.get('/requests').expect(200);
    expect(list.body).toEqual([]);
    await provider.get(`/requests/${id}`).expect(404);
    await provider.post(`/requests/${id}/accept`).expect(409);
  });

  it('lets a provider who became unavailable finish the active request', async () => {
    await provider.post(`/requests/${id}/accept`).expect(200);
    await provider.patch('/providers/me/availability').send({ isAvailable: false }).expect(200);
    await provider.post(`/requests/${id}/complete`).expect(200);
  });
});
