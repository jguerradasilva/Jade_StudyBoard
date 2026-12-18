import { defineConfig } from 'vitest/config';

// Tests that drive a real Chromium through Playwright. Install the browser once with
// `pnpm --filter @jade/core exec playwright-core install chromium`.
export default defineConfig({
  test: {
    include: ['src/**/*.browser.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
