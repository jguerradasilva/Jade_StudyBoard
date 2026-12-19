import { defineConfig } from 'vitest/config';

// Unit tests of the parts that do not need React Native: they run in Node.
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
