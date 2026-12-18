import { defineConfig } from 'vitest/config';

// Tests that call the real Claude API with the developer's own key. Never run in CI.
export default defineConfig({
  test: {
    include: ['src/**/*.live.test.ts'],
    environment: 'node',
    fileParallelism: false,
  },
});
