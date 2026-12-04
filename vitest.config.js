import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['server/test/**/*.test.js', 'shared/test/**/*.test.js'],
    testTimeout: 12_000,
    hookTimeout: 180_000,
    fileParallelism: false,
  },
});
