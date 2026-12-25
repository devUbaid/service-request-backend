import * as bcrypt from 'bcrypt';
import { sql } from 'drizzle-orm';
import type { Database } from './database.module';
import { users, UserRole } from './schema';

export const SEED_USERS: { email: string; role: UserRole }[] = [
  { email: 'customer1@example.com', role: 'CUSTOMER' },
  { email: 'customer2@example.com', role: 'CUSTOMER' },
  { email: 'provider1@example.com', role: 'PROVIDER' },
  { email: 'provider2@example.com', role: 'PROVIDER' },
  { email: 'provider3@example.com', role: 'PROVIDER' },
];

// Safe to run again, it only updates the password.
export async function seedUsers(db: Database, password: string, rounds = 12) {
  const passwordHash = await bcrypt.hash(password, rounds);
  await db
    .insert(users)
    .values(SEED_USERS.map((user) => ({ ...user, passwordHash })))
    .onConflictDoUpdate({
      target: users.email,
      set: { passwordHash: sql`excluded.password_hash` },
    });
}
