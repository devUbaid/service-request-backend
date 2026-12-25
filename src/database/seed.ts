import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';
import { SEED_USERS, seedUsers } from './seed-users';

async function main() {
  const { DATABASE_URL, SEED_PASSWORD } = process.env;
  if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');
  if (!SEED_PASSWORD || SEED_PASSWORD.length < 8) {
    throw new Error('SEED_PASSWORD must be set to at least 8 characters');
  }

  const pool = new Pool({ connectionString: DATABASE_URL });
  try {
    await seedUsers(drizzle(pool, { schema }), SEED_PASSWORD);
  } finally {
    await pool.end();
  }
  console.log('Seeded test accounts (password: SEED_PASSWORD from your .env):');
  for (const user of SEED_USERS) console.log(`  ${user.role.padEnd(8)} ${user.email}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
