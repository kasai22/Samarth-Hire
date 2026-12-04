import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Regression for "Sign In accepted, but the page stays on /login": the admin sign-in must reach
// the MFA step on the admin host (lib/action-navigation.ts). Needs a real Admin on the hosted DEV
// project (D-89), so it runs only when credentials are supplied, from either
//   E2E_ADMIN_EMAIL + E2E_ADMIN_PASSWORD, or
//   E2E_ADMIN_CREDENTIALS_FILE (JSON with { email, temporaryPassword } or { email, password }).
// Credentials are never logged. The test never starts authenticator enrolment, so no QR code or
// MFA secret is created or read; the MFA -> console step is covered by test/admin-login-flow.test.ts.

function adminCredentials(): { email: string; password: string } | null {
  const file = process.env.E2E_ADMIN_CREDENTIALS_FILE;
  if (file) {
    const j = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    const password = j.password ?? j.temporaryPassword;
    return j.email && password ? { email: j.email, password } : null;
  }
  const { E2E_ADMIN_EMAIL: email, E2E_ADMIN_PASSWORD: password } = process.env;
  return email && password ? { email, password } : null;
}

const creds = adminCredentials();
const MFA_HEADINGS = /^(Set up two-step verification|Enter your verification code)$/;

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${ADMIN}/login`);
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('admin sign-in reaches MFA (live dev Admin)', () => {
  test.skip(!creds, 'set E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD or E2E_ADMIN_CREDENTIALS_FILE');

  test('a wrong password stays on sign-in with an error and no session', async ({ page, context }) => {
    await signIn(page, creds!.email, `wrong-${randomBytes(12).toString('base64url')}`);
    await expect(page.locator('.sm-banner--danger')).toContainText("don't match an account");
    await expect(page).toHaveURL(`${ADMIN}/login`);
    expect((await context.cookies()).some((c) => c.name.startsWith('sam-admin-auth'))).toBe(false);
  });

  test('the Admin password leads to the MFA step, and the console stays behind MFA', async ({ page, context }) => {
    await signIn(page, creds!.email, creds!.password);
    await expect(page).toHaveURL(`${ADMIN}/mfa`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(MFA_HEADINGS);

    // The session lives in a host-only admin cookie; nothing is set for the app host.
    const cookies = await context.cookies();
    const admin = cookies.filter((c) => c.name.startsWith('sam-admin-auth'));
    expect(admin.length).toBeGreaterThan(0);
    for (const c of admin) expect(c.domain).toBe('admin.localhost');
    expect(cookies.some((c) => c.name.startsWith('sam-app-auth'))).toBe(false);

    // Password alone (aal1) never opens the console.
    for (const path of ['/', '/job-edits', '/packages', '/rewards']) {
      await page.goto(`${ADMIN}${path}`);
      await expect(page, path).toHaveURL(`${ADMIN}/mfa`);
    }
    // The admin session is not an employer session on the app host.
    await page.goto(`${APP}/dashboard`);
    await expect(page).toHaveURL(`${APP}/login`);

    // Signing out ends the session.
    await page.goto(`${ADMIN}/mfa`);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(`${ADMIN}/login`);
    await page.goto(`${ADMIN}/mfa`);
    await expect(page).toHaveURL(`${ADMIN}/login`);
  });
});
