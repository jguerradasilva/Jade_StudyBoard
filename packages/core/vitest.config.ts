import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Tests that need a real browser run with `pnpm test:browser`. Tests that call the real
    // Claude API run with `pnpm record:reference`.
    exclude: ['src/**/*.browser.test.ts', 'src/**/*.live.test.ts'],
    environment: 'node',
  },
});
