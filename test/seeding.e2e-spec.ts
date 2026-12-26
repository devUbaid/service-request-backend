import { spawnSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import {
  DATABASE_MARKERS,
  testDatabaseTarget,
  verifyDatabase,
} from '../src/database/database-safety';
import { runSeed } from '../src/database/run-seed';
import { SEED_USERS } from '../src/database/seed-users';
import globalSetup from './global-setup';
import { assertTestDatabase, createApp, database, resetDatabase } from './helpers';

// Row count and checksum of every table, read without any write access.
async function snapshot(connectionString: string) {
  const client = new Client({ connectionString, options: '-c default_transaction_read_only=on' });
  await client.connect();
  try {
    const tables = await client.query(
      `SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables
       WHERE schemaname IN ('public', 'drizzle') ORDER BY 1`,
    );
    const result: Record<string, unknown> = {};
    for (const { name } of tables.rows) {
      const { rows } = await client.query(
        `SELECT count(*)::int AS total, md5(string_agg(t::text, ',' ORDER BY t::text)) AS checksum
         FROM ${name} t`,
      );
      result[name] = rows[0];
    }
    return result;
  } finally {
    await client.end();
  }
}

describe('Database seeding', () => {
  let app: INestApplication;
  const testUrl = () => process.env.TEST_DATABASE_URL as string;
  const env = (overrides: Record<string, string | undefined>) => ({
    ...process.env,
    ...overrides,
  });
  // The test database plays the development one, so real development data is never used.
  const developmentEnv = () =>
    env({
      NODE_ENV: 'development',
      DATABASE_URL: testUrl(),
      TEST_DATABASE_URL: 'postgres://other@localhost:5432/other_test',
    });

  beforeAll(async () => {
    app = await createApp();
    await resetDatabase(app);
  });
  afterAll(() => app.close());

  // Checks the connection first, then deletes.
  const emptyTables = async () => {
    const db = database(app);
    await assertTestDatabase(db);
    await db.execute(sql`TRUNCATE service_requests, users`);
  };
  beforeEach(emptyTables);

  const userCount = async () => {
    const { rows } = await database(app).execute(sql`SELECT count(*)::int AS total FROM users`);
    return rows[0].total;
  };

  // Changes the marker only on the test database, checked by name, user and current marker.
  const mark = async (from: 'development' | 'test', to: 'development' | 'test') => {
    const db = database(app);
    const target = testDatabaseTarget(process.env);
    await verifyDatabase((text) => db.execute(sql.raw(text)), {
      ...target,
      marker: DATABASE_MARKERS[from],
    });
    const name = sql.identifier(target.database);
    await db.execute(sql`COMMENT ON DATABASE ${name} IS ${sql.raw(`'${DATABASE_MARKERS[to]}'`)}`);
  };

  it.each(['production', 'staging', 'prod', 'Development', '', undefined])(
    'is blocked when NODE_ENV is %p',
    async (NODE_ENV) => {
      await expect(runSeed(env({ NODE_ENV }))).rejects.toThrow('Seeding is only allowed');
      expect(await userCount()).toBe(0);
    },
  );

  it('is blocked from the command line in production', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/database/seed.ts'], {
      env: env({ NODE_ENV: 'production' }),
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Seeding stopped');
    expect(result.stderr).not.toContain(new URL(testUrl()).password || testUrl());
  });

  it('adds the users to the test database, not the one in DATABASE_URL', async () => {
    const DATABASE_URL = process.env.DEV_DATABASE_URL;
    const target = await runSeed(env({ NODE_ENV: 'test', DATABASE_URL }));

    expect(target.url).toBe(testUrl());
    expect(await userCount()).toBe(SEED_USERS.length);
  });

  it('adds the users to a development database, and can run again', async () => {
    await mark('test', 'development');
    try {
      await runSeed(developmentEnv());
      await runSeed(developmentEnv());
      expect(await userCount()).toBe(SEED_USERS.length);
    } finally {
      await mark('development', 'test');
    }
  });

  it('is blocked in development when the database is not marked for it', async () => {
    await expect(runSeed(developmentEnv())).rejects.toThrow('not marked');
    expect(await userCount()).toBe(0);
  });

  it('is blocked when both URLs point to the same database', async () => {
    const same = env({ NODE_ENV: 'development', DATABASE_URL: testUrl() });
    await expect(runSeed(same)).rejects.toThrow('databases must be different');
    expect(await userCount()).toBe(0);
  });

  it('needs a password of at least 8 characters', async () => {
    const short = env({ NODE_ENV: 'test', SEED_PASSWORD: 'short' });
    await expect(runSeed(short)).rejects.toThrow('at least 8 characters');
    expect(await userCount()).toBe(0);
  });

  it('empties no tables when the environment is unsafe', async () => {
    await runSeed(env({ NODE_ENV: 'test' }));
    process.env.NODE_ENV = 'production';
    try {
      await expect(emptyTables()).rejects.toThrow('NODE_ENV');
    } finally {
      process.env.NODE_ENV = 'test';
    }
    expect(await userCount()).toBe(SEED_USERS.length);
  });

  it('leaves the development database unchanged when tests wipe and seed', async () => {
    const devUrl = process.env.DEV_DATABASE_URL as string;
    const before = await snapshot(devUrl);

    await globalSetup();
    await resetDatabase(app);
    await runSeed(env({ NODE_ENV: 'test' }));

    expect(await snapshot(devUrl)).toEqual(before);
  });
});
