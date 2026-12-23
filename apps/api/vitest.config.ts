import { defineConfig } from 'vitest/config';
import { TEST_WORKERS } from './src/tests/helpers/worker-database';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: './src/tests/global-setup.ts',
    setupFiles: ['./src/tests/setup-env.ts'],
    // Each worker has its own database (see setup-env), so the count is fixed.
    maxWorkers: TEST_WORKERS,
  },
});
