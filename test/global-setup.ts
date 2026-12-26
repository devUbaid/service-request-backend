import { Client } from 'pg';
import { testDatabaseTarget, verifyTestDatabase } from '../src/database/database-safety';
import { runMigrations } from '../src/database/run-migrations';
import './env';

export default async function globalSetup() {
  const { url } = testDatabaseTarget(process.env);
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    // Check the real database before dropping anything.
    await verifyTestDatabase((text) => client.query(text), process.env);
    await client.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public');
  } finally {
    await client.end();
  }
  await runMigrations(url);
}
