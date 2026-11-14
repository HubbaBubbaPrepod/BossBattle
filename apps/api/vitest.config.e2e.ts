import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Suites share a test database; worker publication must not drain another suite's outbox.
    fileParallelism: false,
  },
});
