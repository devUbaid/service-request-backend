import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { DRIZZLE } from '../src/database/database.module';
import { createApp, http } from './helpers';

describe('GET /health', () => {
  let app: INestApplication;
  afterEach(() => app.close());

  it('reports ok, without a token, when the database answers', async () => {
    app = await createApp();
    const res = await http(app).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('returns 503, without leaking details, when the database does not', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DRIZZLE)
      .useValue({ execute: () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.5')) })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();

    const res = await http(app).get('/health').expect(503);
    expect(res.body.message).toBe('Database unavailable');
    expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
  });
});
