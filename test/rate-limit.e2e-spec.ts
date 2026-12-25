import './rate-limit.env';
import { createApp, http } from './helpers';

describe('Login rate limit', () => {
  it('returns 429 after too many attempts', async () => {
    const app = await createApp();
    const attempt = () =>
      http(app).post('/auth/login').send({ email: 'ghost@example.com', password: 'nope' });

    for (let i = 0; i < 3; i++) await attempt().expect(401);
    await attempt().expect(429);
    await app.close();
  });
});
