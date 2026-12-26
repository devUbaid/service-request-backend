import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { seedTarget, verifyDatabase, verifyTestDatabase } from './database-safety';
import * as schema from './schema';
import { seedUsers } from './seed-users';

export async function runSeed(env: NodeJS.ProcessEnv) {
  // Throws before connecting, if seeding is not allowed here.
  const target = seedTarget(env);
  const password = env.SEED_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error('SEED_PASSWORD must be set to at least 8 characters');
  }

  const pool = new Pool({ connectionString: target.url });
  try {
    const query = (text: string) => pool.query(text);
    if (env.NODE_ENV === 'test') await verifyTestDatabase(query, env);
    else await verifyDatabase(query, target);

    await seedUsers(drizzle(pool, { schema }), password);
  } finally {
    await pool.end();
  }
  return target;
}
