import './logging.env';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { logStream } from '../src/logging/logger.config';
import {
  actor,
  assertTestDatabase,
  availableProvider,
  createRequest,
  database,
  http,
  password,
  resetDatabase,
} from './helpers';

describe('Structured logging', () => {
  let app: INestApplication;
  let lines: string[] = [];
  const entries = () => lines.map((line) => JSON.parse(line));

  beforeAll(async () => {
    jest.spyOn(logStream, 'write').mockImplementation((line) => {
      lines.push(line);
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(app.get(Logger));
    configureApp(app);
    await app.listen(0);
    await resetDatabase(app);
  });
  afterAll(() => app.close());
  beforeEach(() => {
    lines = [];
  });

  it('writes one JSON line per request, with the request id', async () => {
    const res = await http(app).get('/requests').expect(401);
    const id = res.headers['x-request-id'];

    expect(id).toEqual(expect.any(String));
    expect(entries()).toEqual([
      expect.objectContaining({
        req: { id, method: 'GET', url: '/requests' },
        res: { statusCode: 401 },
        responseTime: expect.any(Number),
      }),
    ]);
  });

  it('does not log health checks', async () => {
    await http(app).get('/health').expect(200);
    expect(lines).toEqual([]);
  });

  it('keeps a safe request id and replaces an unsafe one', async () => {
    const send = (id: string) => http(app).get('/requests').set('x-request-id', id);
    expect((await send('trace-123')).headers['x-request-id']).toBe('trace-123');
    expect((await send('bad id {}')).headers['x-request-id']).not.toBe('bad id {}');
  });

  it('records request events', async () => {
    const customer = await actor(app, 'customer1@example.com');
    const provider = await availableProvider(app, 'provider1@example.com');
    const id = await createRequest(customer);
    await provider.post(`/requests/${id}/accept`).expect(200);
    await provider.post(`/requests/${id}/accept`).expect(200);
    await provider.post(`/requests/${id}/complete`).expect(200);
    const second = await createRequest(customer);
    await customer.post(`/requests/${second}/cancel`).expect(200);

    const events = entries().filter((e) => e.serviceRequestId);
    expect(events.map((e) => e.msg)).toEqual([
      'Request created',
      'Request accepted', // a repeated accept is not logged again
      'Request completed',
      'Request created',
      'Request cancelled',
    ]);
    expect(events[1]).toMatchObject({ serviceRequestId: id, userId: provider.id });
  });

  it('logs why a query failed, without the values sent to it', async () => {
    const db = database(app);
    await assertTestDatabase(db);
    await db.execute(sql`ALTER TABLE users RENAME COLUMN location_lat TO moved`);
    try {
      const res = await http(app)
        .post('/auth/login')
        .send({ email: 'customer1@example.com', password: password() })
        .expect(500);
      expect(res.body.message).toBe('Internal server error');
    } finally {
      await db.execute(sql`ALTER TABLE users RENAME COLUMN moved TO location_lat`);
    }

    expect(entries().find((e) => e.context === 'AllExceptionsFilter')).toMatchObject({
      msg: 'Database query failed',
      code: '42703',
      reason: 'column "location_lat" does not exist',
      query: expect.stringContaining('from "users"'),
    });
    expect(lines.join('')).not.toContain('customer1@example.com');
  });

  it('never logs passwords or tokens', async () => {
    const res = await http(app)
      .post('/auth/login')
      .send({ email: 'customer1@example.com', password: password() })
      .expect(200);
    await http(app)
      .get('/requests')
      .set('Authorization', `Bearer ${res.body.accessToken}`)
      .expect(200);

    const output = lines.join('');
    expect(output).toContain('/auth/login');
    expect(output).not.toContain(password());
    expect(output).not.toContain(res.body.accessToken);
    expect(output).not.toMatch(/authorization/i);
  });
});
