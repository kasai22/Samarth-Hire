import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Enterprise A1: admin sign-in, MFA and password reset screens on the admin host only.
// (Signing in with a real admin and TOTP needs the hosted dev project, D-89.)
test.describe('admin auth screens', () => {
  test('admin sign-in has a real form and a reset link, with no sign-up', async ({ page }) => {
    await page.goto(`${ADMIN}/login`);
    await expect(page.getByLabel('Email', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Forgot your password?' })).toBeVisible();
    await expect(page.getByRole('link', { name: /register|create/i })).toHaveCount(0);
  });

  test('MFA and admin pages send signed-out visitors to sign-in', async ({ page }) => {
    for (const path of ['/mfa', '/job-edits', '/packages']) {
      await page.goto(`${ADMIN}${path}`);
      await expect(page).toHaveURL(`${ADMIN}/login`);
    }
  });

  test('admin password reset exists on the admin host only', async ({ page }) => {
    await page.goto(`${ADMIN}/forgot-password`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reset your password');
    // On the app host /mfa is just an unknown employer section: sign-in, never the admin MFA screen.
    await page.goto(`${APP}/mfa`);
    await expect(page).toHaveURL(`${APP}/login`);
    await expect(page.getByRole('heading', { name: 'Set up two-step verification' })).toHaveCount(0);
  });

  test('sign-out and email links stay on the admin host', async ({ page }) => {
    // Route handlers once built redirects from the bind address and sent admins to the app host.
    await page.goto(`${ADMIN}/auth/confirm?code=expired`);
    await expect(page).toHaveURL(`${ADMIN}/login?error=link_expired`);
    await page.goto(`${ADMIN}/login`);
    await page.evaluate(() => {
      const f = document.createElement('form');
      f.method = 'post';
      f.action = '/logout';
      document.body.append(f);
      f.submit();
    });
    await expect(page).toHaveURL(`${ADMIN}/login`);
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/employers/i);
  });

  test('a deactivated admin sees why they were signed out', async ({ page }) => {
    await page.goto(`${ADMIN}/login?error=deactivated`);
    await expect(page.getByText('Your admin access has been switched off.', { exact: false })).toBeVisible();
  });
});
