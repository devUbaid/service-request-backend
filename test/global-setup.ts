import { Client } from 'pg';
import { runMigrations } from '../src/database/run-migrations';
import './env';

export default async function globalSetup() {
  const url = process.env.TEST_DATABASE_URL as string;
  const client = new Client({ connectionString: url });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
  await client.query('DROP SCHEMA IF EXISTS public CASCADE');
  await client.query('CREATE SCHEMA public');
  await client.end();
  await runMigrations(url);
}
