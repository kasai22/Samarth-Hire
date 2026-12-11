import { expect, test } from '@playwright/test';
import { APP } from '../playwright.config';

// Release Phase 6: slow-network and error-state behaviour of the first page an employer sees.
// Target users are often on mobile data, so the sign-in page must become usable on a slow
// connection, and a dropped connection must end in a readable, recoverable message.

test('sign-in is readable and usable on a slow (~3G) connection', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  // About 400 kbit/s down with 400 ms round trips: a poor mobile-data connection.
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: 50 * 1024,
    uploadThroughput: 25 * 1024,
  });
  const start = Date.now();
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const readableMs = Date.now() - start;
  await page.waitForLoadState('load', { timeout: 30_000 });
  const loadedMs = Date.now() - start;
  console.log(`slow network: heading after ${readableMs} ms, fully loaded after ${loadedMs} ms`);
  expect(readableMs).toBeLessThan(6_000); // measured ~2.3 s
  expect(loadedMs).toBeLessThan(15_000); // measured ~6.1 s
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
});

test('a dropped connection on submit shows a recoverable message, not a blank page', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${APP}/login`);
  await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.getByLabel('Email address').fill('nobody@example.test');
  await page.getByLabel('Password').fill('Wrong-password-1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Something went wrong')).toBeVisible();
  await expect(page.getByText('Your information is safe')).toBeVisible();
  // The password never ends up in the page or the address bar.
  expect(page.url()).not.toContain('Wrong-password-1');
  expect(await page.locator('body').innerText()).not.toContain('Wrong-password-1');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Sign in to Samarth Hire for employers',
  );
  expect(errors).toEqual([]);
});
