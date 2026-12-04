import { defineConfig, devices } from '@playwright/test';

// Smoke tests against a production build (`pnpm build` first). Runs without Supabase credentials:
// the shell must render, route by host and refuse cross-host access even when auth is unconfigured.
const PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      // `next start` runs NODE_ENV=production; declare the test deployment so the fake payment
      // provider is allowed (D-106). A production deployment can never be declared as test.
      SAMARTH_ENV: 'test',
      NEXT_PUBLIC_APP_ORIGIN: `http://localhost:${PORT}`,
      NEXT_PUBLIC_ADMIN_ORIGIN: `http://admin.localhost:${PORT}`,
    },
  },
});

export const APP = `http://localhost:${PORT}`;
export const ADMIN = `http://admin.localhost:${PORT}`;
