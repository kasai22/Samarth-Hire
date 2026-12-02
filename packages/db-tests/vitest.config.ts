import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each test file boots its own in-memory Postgres; boot + migrations take a few seconds.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
