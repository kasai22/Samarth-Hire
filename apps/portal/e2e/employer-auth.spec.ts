import { expect, test } from '@playwright/test';
import { APP } from '../playwright.config';

// Enterprise E1: public employer auth screens render real, labelled forms; setup and workspace pages
// require a session. (Journeys that need a real account run against the hosted dev project, D-89.)
test.describe('employer auth screens', () => {
  test('registration form has every required, labelled field', async ({ page }) => {
    const res = await page.goto(`${APP}/register`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create your employer account');
    for (const label of ['Your full name', 'Work email', 'Mobile number', 'Create a password']) {
      await expect(page.getByLabel(label, { exact: false }).first()).toBeVisible();
    }
    await expect(page.getByRole('checkbox')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  });

  test('registration validates on the server and keeps typed values (no password echo)', async ({ page }) => {
    await page.goto(`${APP}/register`);
    await page.getByLabel('Your full name').fill('Test Person');
    await page.getByLabel('Work email').fill('not-an-email');
    await page.getByLabel('Create a password').fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Enter an email address like name@company.com.')).toBeVisible();
    await expect(page.getByLabel('Your full name')).toHaveValue('Test Person');
    await expect(page.getByLabel('Create a password')).toHaveValue('');
  });

  test('sign-in, forgot-password and check-email pages render', async ({ page }) => {
    await page.goto(`${APP}/login`);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Forgot your password?' })).toBeVisible();
    await page.goto(`${APP}/forgot-password`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Reset your password');
    await page.goto(`${APP}/check-email`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Check your email');
  });

  test('an expired email link lands on sign-in with an explanation', async ({ page }) => {
    await page.goto(`${APP}/auth/confirm?token_hash=bogus&type=signup&next=//evil.test`);
    await expect(page).toHaveURL(`${APP}/login?error=link_expired`);
    await expect(page.getByText('This link has expired or was already used.')).toBeVisible();
  });

  test('setup and workspace pages require a session', async ({ page }) => {
    for (const path of ['/onboarding', '/verify-mobile', '/company']) {
      await page.goto(`${APP}${path}`);
      await expect(page).toHaveURL(`${APP}/login`);
    }
  });
});
