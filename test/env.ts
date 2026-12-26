import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { testDatabaseTarget } from '../src/database/database-safety';

// Keep the development URL, the app is pointed at the test database below.
process.env.DEV_DATABASE_URL ||= process.env.DATABASE_URL ?? '';

// Stops here if NODE_ENV or the database URLs are unsafe.
process.env.DATABASE_URL = testDatabaseTarget(process.env).url;
process.env.JWT_SECRET ||= randomBytes(32).toString('hex');
process.env.SEED_PASSWORD ||= randomBytes(8).toString('hex');
process.env.LOGIN_RATE_LIMIT = '1000';
process.env.LOG_LEVEL = 'silent';
