import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each test file boots its own in-memory Postgres; boot + migrations take a few seconds.
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Every worker holds a full PGlite instance (~hundreds of MB); unbounded parallelism can exhaust
    // memory on developer machines as the number of test files grows.
    maxWorkers: 4,
  },
});
