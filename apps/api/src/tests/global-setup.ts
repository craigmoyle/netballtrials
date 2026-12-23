import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from 'dotenv';
import { isTestDatabaseUrl } from '../validation/database-url';
import { TEST_WORKERS, workerDatabaseUrl } from './helpers/worker-database';

config({ path: '.env.test' });

export default async function setup(): Promise<void> {
  const base = process.env.DATABASE_URL;
  if (!isTestDatabaseUrl(base)) {
    throw new Error('Refusing to run tests: DATABASE_URL must name a database ending in _test. Check apps/api/.env.test.');
  }

  // migrate deploy creates a database that is missing.
  await Promise.all(Array.from({ length: TEST_WORKERS }, (_, index) => promisify(execFile)('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: workerDatabaseUrl(base!, index + 1) },
  })));
}
