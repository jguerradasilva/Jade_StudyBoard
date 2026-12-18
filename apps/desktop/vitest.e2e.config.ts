import { defineConfig } from 'vitest/config';

// Tests that launch the built app. Run with `pnpm test:e2e`, which builds first.
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
