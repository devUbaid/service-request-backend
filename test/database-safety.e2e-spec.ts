import { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import {
  parseDatabaseUrl,
  testDatabaseTarget,
  verifyTestDatabase,
} from '../src/database/database-safety';
import globalSetup from './global-setup';
import { createApp, database, resetDatabase } from './helpers';

const DEV = 'postgres://dev_user:dev-secret@localhost:5432/service_requests';
const TEST = 'postgres://test_user:test-secret@localhost:5432/service_requests_test';
const valid = { NODE_ENV: 'test', DATABASE_URL: DEV, TEST_DATABASE_URL: TEST };

describe('Test database settings', () => {
  it('accepts a valid configuration', () => {
    expect(testDatabaseTarget(valid)).toMatchObject({
      database: 'service_requests_test',
      user: 'test_user',
      devDatabase: 'service_requests',
      marker: 'service-requests:test',
    });
  });

  it.each([undefined, '', 'development', 'production', 'staging', 'TEST'])(
    'refuses NODE_ENV %p',
    (NODE_ENV) => {
      expect(() => testDatabaseTarget({ ...valid, NODE_ENV })).toThrow('NODE_ENV must be "test"');
    },
  );

  it.each([
    ['a missing URL', undefined, 'is not set'],
    ['text that is not a URL', 'service_requests_test', 'is not a valid URL'],
    ['another protocol', 'http://u:p@localhost:5432/app_test', 'must be a postgres URL'],
    ['a remote host', 'postgres://u:p@db.example.com:5432/app_test', 'local server'],
    ['no port', 'postgres://u:p@localhost/app_test', 'must include the port'],
    ['no user', 'postgres://localhost:5432/app_test', 'has no user'],
    ['no database name', 'postgres://u:p@localhost:5432/', 'database name'],
    ['a name with "test" inside only', 'postgres://u:p@localhost:5432/test_prod', '"_test"'],
    ['a host override', `${TEST}?host=db.example.com`, 'not allowed: host'],
    ['a database override', `${TEST}?database=service_requests`, 'not allowed: database'],
  ])('refuses %s', (_case, TEST_DATABASE_URL, message) => {
    expect(() => testDatabaseTarget({ ...valid, TEST_DATABASE_URL })).toThrow(message);
  });

  it.each([
    ['is missing', undefined, 'DATABASE_URL is not set'],
    ['is invalid', 'nonsense', 'DATABASE_URL is not a valid URL'],
    [
      'has the same database',
      'postgres://dev_user:p@127.0.0.1:5432/service_requests_test',
      'databases must be different',
    ],
    ['has the same user', 'postgres://test_user:p@localhost:5432/service_requests', 'users must'],
  ])('refuses when the development URL %s', (_case, DATABASE_URL, message) => {
    expect(() => testDatabaseTarget({ ...valid, DATABASE_URL })).toThrow(message);
  });

  it('never puts the password in an error', () => {
    const read = () => parseDatabaseUrl('postgres://u:hunter2@[bad', 'TEST_DATABASE_URL');
    expect(read).toThrow('TEST_DATABASE_URL is not a valid URL');
    expect(read).not.toThrow(/hunter2/);
  });
});

describe('Connected database check', () => {
  const server = {
    database: 'service_requests_test',
    user: 'test_user',
    marker: 'service-requests:test',
    privileged: false,
  };
  // A pretend server, to test answers we cannot create for real.
  const answers = (row: object, canReachDev = false) => {
    let call = 0;
    return async () => ({ rows: [call++ === 0 ? row : { allowed: canReachDev }] });
  };

  it('accepts the expected database', async () => {
    await expect(verifyTestDatabase(answers(server), valid)).resolves.toBeUndefined();
  });

  it.each([
    ['another database', { ...server, database: 'service_requests' }, 'does not match'],
    ['another user', { ...server, user: 'dev_user' }, 'does not match'],
    ['no marker', { ...server, marker: null }, 'not marked'],
    ['a development marker', { ...server, marker: 'service-requests:development' }, 'not marked'],
    ['a superuser', { ...server, privileged: true }, 'must not be a superuser'],
  ])('refuses %s', async (_case, row, message) => {
    await expect(verifyTestDatabase(answers(row), valid)).rejects.toThrow(message);
  });

  it('refuses a test user that can connect to the development database', async () => {
    await expect(verifyTestDatabase(answers(server, true), valid)).rejects.toThrow(
      'can connect to the development database',
    );
  });
});

describe('Destructive steps (real PostgreSQL)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
  });
  afterAll(() => app.close());
  beforeEach(() => resetDatabase(app));

  const userCount = async () => {
    const { rows } = await database(app).execute(sql`SELECT count(*)::int AS total FROM users`);
    return rows[0].total;
  };

  const mark = async (marker: string | null) => {
    const name = sql.identifier(testDatabaseTarget(process.env).database);
    const value = sql.raw(marker ? `'${marker}'` : 'NULL');
    await database(app).execute(sql`COMMENT ON DATABASE ${name} IS ${value}`);
  };

  it.each(['development', 'production', 'staging'])(
    'delete nothing when NODE_ENV is %s',
    async (nodeEnv) => {
      process.env.NODE_ENV = nodeEnv;
      try {
        await expect(resetDatabase(app)).rejects.toThrow('NODE_ENV');
        await expect(globalSetup()).rejects.toThrow('NODE_ENV');
      } finally {
        process.env.NODE_ENV = 'test';
      }
      expect(await userCount()).toBe(5);
    },
  );

  it('delete nothing in a database without the test marker', async () => {
    await mark(null);
    try {
      await expect(resetDatabase(app)).rejects.toThrow('not marked');
      await expect(globalSetup()).rejects.toThrow('not marked');
      expect(await userCount()).toBe(5);
    } finally {
      await mark('service-requests:test');
    }
  });
});
