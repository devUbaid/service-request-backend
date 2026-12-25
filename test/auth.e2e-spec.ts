import { INestApplication } from '@nestjs/common';
import { createApp, http, password, resetDatabase } from './helpers';

describe('POST /auth/login', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
    await resetDatabase(app);
  });
  afterAll(() => app.close());

  const login = (body: object) => http(app).post('/auth/login').send(body);

  it('returns a token and no password data', async () => {
    const res = await login({ email: 'Customer1@example.com', password: password() }).expect(200);
    expect(res.body).toEqual({
      accessToken: expect.any(String),
      user: { id: expect.any(String), email: 'customer1@example.com', role: 'CUSTOMER' },
    });
  });

  it('answers a wrong password and an unknown account identically', async () => {
    const wrong = await login({ email: 'customer1@example.com', password: 'nope' }).expect(401);
    const unknown = await login({ email: 'ghost@example.com', password: 'nope' }).expect(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('validates the body', async () => {
    await login({ email: 'not-an-email', password: 'x' }).expect(400);
    await login({ email: 'customer1@example.com' }).expect(400);
  });
});
