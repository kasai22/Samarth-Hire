import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Enterprise E2: team pages require a session; invitation links never reveal anything for a bad token.
// (Accepting real invitations needs accounts on the hosted dev project, D-89; the database suite
// covers the acceptance rules.)
test.describe('employer team', () => {
  test('a malformed invitation link shows a safe explanation, not an error page', async ({ page }) => {
    const res = await page.goto(`${APP}/invite/not-a-token`);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText("This invitation can't be used");
    await expect(page.getByText("This invitation link isn't valid.", { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to sign in' })).toBeVisible();
  });

  test('team, activity and job pages require sign-in', async ({ page }) => {
    for (const path of ['/team', '/activity', '/jobs', '/jobs/new', '/jobs/00000000-0000-0000-0000-000000000000/edit']) {
      await page.goto(`${APP}${path}`);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('invitation links do not exist on the admin host', async ({ page }) => {
    const res = await page.goto(`${ADMIN}/invite/${'a'.repeat(64)}`);
    expect(res?.status()).toBe(404);
  });
});
