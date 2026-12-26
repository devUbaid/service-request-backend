// Checks done before seeding or wiping a database.

// Set on the database itself by an admin, see the db/ folder.
export const DATABASE_MARKERS = {
  development: 'service-requests:development',
  test: 'service-requests:test',
} as const;

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export class UnsafeDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeDatabaseError';
  }
}

export interface DatabaseTarget {
  url: string;
  host: string;
  port: string;
  database: string;
  user: string;
}

export type Query = (text: string) => Promise<{ rows: unknown[] }>;

type Env = Record<string, string | undefined>;

// Never put the URL in an error message, it has the password.
export function parseDatabaseUrl(
  value: string | undefined,
  name: string,
  allowedParams: string[] = [],
): DatabaseTarget {
  const fail = (reason: string) => new UnsafeDatabaseError(`${name} ${reason}`);
  if (!value) throw fail('is not set');

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw fail('is not a valid URL');
  }

  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw fail('must be a postgres URL');
  if (!url.hostname) throw fail('has no host');
  if (!url.username) throw fail('has no user');

  const database = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(database)) throw fail('has a missing or invalid database name');

  // Parameters like ?host= can point the connection somewhere else.
  const extra = [...url.searchParams.keys()].filter((key) => !allowedParams.includes(key));
  if (extra.length > 0) throw fail(`has parameters that are not allowed: ${extra.join(', ')}`);

  return {
    url: value,
    host: LOCAL_HOSTS.includes(url.hostname) ? 'localhost' : url.hostname,
    port: url.port,
    database,
    user: decodeURIComponent(url.username),
  };
}

// Tests delete data, so every rule here is strict.
export function testDatabaseTarget(env: Env) {
  if (env.NODE_ENV !== 'test') {
    throw new UnsafeDatabaseError('NODE_ENV must be "test" to change the test database');
  }

  const test = parseDatabaseUrl(env.TEST_DATABASE_URL, 'TEST_DATABASE_URL');
  if (test.host !== 'localhost') {
    throw new UnsafeDatabaseError('TEST_DATABASE_URL must point to a local server');
  }
  if (!test.port) throw new UnsafeDatabaseError('TEST_DATABASE_URL must include the port');
  if (!test.database.endsWith('_test')) {
    throw new UnsafeDatabaseError('TEST_DATABASE_URL database name must end with "_test"');
  }

  // The tests replace DATABASE_URL, so they keep the original in DEV_DATABASE_URL.
  const dev = parseDatabaseUrl(env.DEV_DATABASE_URL || env.DATABASE_URL, 'DATABASE_URL', [
    'sslmode',
  ]);
  if (test.database === dev.database) {
    throw new UnsafeDatabaseError('Development and test databases must be different');
  }
  if (test.user === dev.user) {
    throw new UnsafeDatabaseError('Development and test database users must be different');
  }

  return { ...test, marker: DATABASE_MARKERS.test, devDatabase: dev.database };
}

export function developmentDatabaseTarget(env: Env) {
  if (env.NODE_ENV !== 'development') {
    throw new UnsafeDatabaseError('NODE_ENV must be "development" to change this database');
  }

  const dev = parseDatabaseUrl(env.DATABASE_URL, 'DATABASE_URL', ['sslmode']);
  if (env.TEST_DATABASE_URL) {
    const test = parseDatabaseUrl(env.TEST_DATABASE_URL, 'TEST_DATABASE_URL');
    if (test.database === dev.database) {
      throw new UnsafeDatabaseError('Development and test databases must be different');
    }
  }

  return { ...dev, marker: DATABASE_MARKERS.development };
}

// Seeding is allowed in these two environments only.
export function seedTarget(env: Env) {
  if (env.NODE_ENV === 'development') return developmentDatabaseTarget(env);
  if (env.NODE_ENV === 'test') return testDatabaseTarget(env);
  throw new UnsafeDatabaseError(
    `Seeding is only allowed when NODE_ENV is "development" or "test", got "${env.NODE_ENV ?? ''}"`,
  );
}

// Ask the server which database we are really connected to.
export async function verifyDatabase(
  query: Query,
  target: { database: string; user: string; marker: string },
) {
  const { rows } = await query(`
    SELECT current_database() AS "database", current_user AS "user",
      shobj_description(d.oid, 'pg_database') AS marker,
      r.rolsuper OR r.rolcreaterole OR r.rolcreatedb AS privileged
    FROM pg_database d, pg_roles r
    WHERE d.datname = current_database() AND r.rolname = current_user`);
  const actual = rows[0] as
    { database: string; user: string; marker: string | null; privileged: boolean } | undefined;

  if (actual?.database !== target.database || actual.user !== target.user) {
    throw new UnsafeDatabaseError('Connected database or user does not match the URL');
  }
  if (actual.marker !== target.marker) {
    throw new UnsafeDatabaseError(
      `Database "${target.database}" is not marked as "${target.marker}", see README setup`,
    );
  }
  return actual;
}

// Run this before any test that deletes data or changes tables.
export async function verifyTestDatabase(query: Query, env: Env) {
  const target = testDatabaseTarget(env);

  const { privileged } = await verifyDatabase(query, target);
  if (privileged) {
    throw new UnsafeDatabaseError(
      'The test user must not be a superuser or create roles/databases',
    );
  }

  // The name is safe to use here, parseDatabaseUrl checked it.
  const { rows } = await query(`
    SELECT has_database_privilege(current_user, oid, 'CONNECT') AS allowed
    FROM pg_database WHERE datname = '${target.devDatabase}'`);
  if ((rows[0] as { allowed: boolean } | undefined)?.allowed) {
    throw new UnsafeDatabaseError('The test user can connect to the development database');
  }
}
