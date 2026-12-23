import { config } from 'dotenv';
import { workerDatabaseUrl } from './helpers/worker-database';

// Test workers do not inherit the CLI's dotenv loading, so load the test
// environment (including DATABASE_URL) before any module instantiates Prisma.
config({ path: '.env.test' });
process.env.DATABASE_URL = workerDatabaseUrl(process.env.DATABASE_URL!, process.env.VITEST_POOL_ID!);
