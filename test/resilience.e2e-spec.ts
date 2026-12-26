import { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { verifyTestDatabase } from '../src/database/database-safety';
import { assertTestDatabase, createApp, database, http, password, resetDatabase } from './helpers';

// A second connection, checked before it may close other connections.
async function withTestClient(run: (client: Client) => Promise<void>) {
  const client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  try {
    await verifyTestDatabase((text) => client.query(text), process.env);
    await run(client);
  } finally {
    await client.end();
  }
}

describe('Resilience', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
    await resetDatabase(app);
  });
  afterAll(() => app.close());

  const login = () =>
    http(app).post('/auth/login').send({ email: 'customer1@example.com', password: password() });

  it('keeps serving after the database drops its connections', async () => {
    await login().expect(200);

    // Same as a database restart.
    await assertTestDatabase(database(app));
    await withTestClient(async (admin) => {
      const dropped = await admin.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
         WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()`,
      );
      expect(dropped.rowCount).toBeGreaterThan(0);
    });
    await new Promise((resolve) => setTimeout(resolve, 200));

    await login().expect(200);
  });

  it('survives losing a connection in the middle of a transaction', async () => {
    await assertTestDatabase(database(app));
    let closed: number | null = 0;
    await withTestClient(async (admin) => {
      const transaction = database(app).transaction(async (tx) => {
        const { rows } = await tx.execute(sql`SELECT pg_backend_pid() AS pid`);
        const result = await admin.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
           WHERE pid = $1 AND datname = current_database() AND usename = current_user`,
          [rows[0].pid],
        );
        closed = result.rowCount;
        await new Promise((resolve) => setTimeout(resolve, 200));
        await tx.execute(sql`SELECT 1`);
      });
      await expect(transaction).rejects.toThrow();
    });
    expect(closed).toBe(1);
    await login().expect(200);
  });

  it('closes no connections when the environment is unsafe', async () => {
    const terminate = jest.fn();
    process.env.NODE_ENV = 'production';
    try {
      await expect(withTestClient(terminate)).rejects.toThrow('NODE_ENV');
    } finally {
      process.env.NODE_ENV = 'test';
    }
    expect(terminate).not.toHaveBeenCalled();
  });

  it('limits how long a query or an open transaction can hold a connection', async () => {
    const { rows } = await database(app).execute(sql`
      SELECT current_setting('statement_timeout') AS statement,
             current_setting('idle_in_transaction_session_timeout') AS idle`);
    expect(rows[0]).toEqual({ statement: '30s', idle: '30s' });
  });

  it('answers an oversized body with 413, not 500', async () => {
    const res = await http(app)
      .post('/auth/login')
      .send({ email: 'customer1@example.com', password: 'x'.repeat(200_000) })
      .expect(413);
    expect(res.body).toMatchObject({ statusCode: 413, error: 'Payload Too Large' });
  });
});
