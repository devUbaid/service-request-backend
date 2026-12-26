import { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { assertTestDatabase, createApp, database, http, password, resetDatabase } from './helpers';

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
    const admin = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await admin.connect();
    const dropped = await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
       WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()`,
    );
    await admin.end();
    expect(dropped.rowCount).toBeGreaterThan(0);
    await new Promise((resolve) => setTimeout(resolve, 200));

    await login().expect(200);
  });

  it('survives losing a connection in the middle of a transaction', async () => {
    await assertTestDatabase(database(app));
    const admin = new Client({ connectionString: process.env.TEST_DATABASE_URL });
    await admin.connect();

    const transaction = database(app).transaction(async (tx) => {
      const { rows } = await tx.execute(sql`SELECT pg_backend_pid() AS pid`);
      await admin.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await tx.execute(sql`SELECT 1`);
    });

    await expect(transaction).rejects.toThrow();
    await admin.end();
    await login().expect(200);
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
