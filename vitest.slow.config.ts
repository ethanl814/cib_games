import { defineConfig } from 'vitest/config';

// Real-time runs of every game on its own clock (~2 minutes).
export default defineConfig({
  test: {
    include: ['test/**/*.slow.test.ts'],
    testTimeout: 180_000,
  },
});
