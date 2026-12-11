import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

test.describe('employer app host', () => {
  test('renders the employer sign-in page with DS styling and security headers', async ({
    page,
  }) => {
    const res = await page.goto(`${APP}/login`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Sign in to Samarth Hire for employers',
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const headers = res!.headers();
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['strict-transport-security']).toBe('max-age=63072000');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-powered-by']).toBeUndefined();
  });

  test('sends signed-out visitors from protected pages to sign-in', async ({ page }) => {
    for (const path of ['/', '/dashboard', '/jobs', '/candidate-database']) {
      await page.goto(`${APP}${path}`);
      await expect(page).toHaveURL(`${APP}/login`);
    }
  });

  test('admin pages do not exist on the app host', async ({ page }) => {
    for (const path of ['/admin', '/admin/login', '/admin/jobs']) {
      const res = await page.goto(`${APP}${path}`);
      expect(res?.status(), path).toBe(404);
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    }
  });

  test('unknown multi-segment paths are a 404, not a sign-in redirect', async ({ page }) => {
    const res = await page.goto(`${APP}/no-such-page/deeper`);
    expect(res?.status()).toBe(404);
  });
});

test.describe('admin host', () => {
  test('renders the admin sign-in page and sends signed-out visitors there', async ({ page }) => {
    await page.goto(`${ADMIN}/`);
    await expect(page).toHaveURL(`${ADMIN}/login`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Samarth Hire admin');
  });

  test('employer pages and APIs are not served on the admin host', async ({ page }) => {
    await page.goto(`${ADMIN}/candidate-database`);
    await expect(page.getByText('Sign in to Samarth Hire for employers')).toHaveCount(0);
    for (const path of ['/admin/login', '/api/v1/jobs']) {
      const res = await page.goto(`${ADMIN}${path}`);
      expect(res?.status(), path).toBe(404);
    }
  });

  test('health endpoint answers on both hosts', async ({ page }) => {
    for (const origin of [APP, ADMIN]) {
      const res = await page.goto(`${origin}/api/health`);
      expect(res?.status()).toBe(200);
    }
  });
});
