import 'dotenv/config';
import { UnsafeDatabaseError } from './database-safety';
import { runSeed } from './run-seed';
import { SEED_USERS } from './seed-users';

async function main() {
  const { database } = await runSeed(process.env);
  console.log(`Seeded test accounts in "${database}" (password: SEED_PASSWORD from your .env):`);
  for (const user of SEED_USERS) console.log(`  ${user.role.padEnd(8)} ${user.email}`);
}

main().catch((error) => {
  console.error(error instanceof UnsafeDatabaseError ? `Seeding stopped: ${error.message}` : error);
  process.exit(1);
});
