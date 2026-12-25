import 'dotenv/config';
import { randomBytes } from 'node:crypto';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL must be set to run the tests');
// Tests delete all data, so allow only a test database.
if (!new URL(url).pathname.includes('test')) {
  throw new Error('The TEST_DATABASE_URL database name must contain "test"');
}

process.env.DATABASE_URL = url;
process.env.JWT_SECRET ||= randomBytes(32).toString('hex');
process.env.SEED_PASSWORD ||= randomBytes(8).toString('hex');
process.env.LOGIN_RATE_LIMIT = '1000';
process.env.LOG_LEVEL = 'silent';
