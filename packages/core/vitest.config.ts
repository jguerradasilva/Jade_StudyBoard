import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Tests that need a real browser run with `pnpm test:browser`.
    exclude: ['src/**/*.browser.test.ts'],
    environment: 'node',
  },
});
