import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Release Phase 2: dashboard, analytics, notifications and support are employer pages behind the
// employer session, and none of them exists on the admin host. (Signed-in journeys run against the
// hosted dev project with synthetic accounts; the database suite covers scope and figures.)
const PAGES = ['/dashboard', '/analytics', '/analytics?days=30', '/notifications', '/notifications?view=unread', '/support'];

test.describe('employer insights, inbox and support', () => {
  test('require an employer sign-in', async ({ page }) => {
    for (const path of PAGES) {
      await page.goto(`${APP}${path}`);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });

  test('are not served on the admin host', async ({ page }) => {
    for (const path of ['/analytics', '/notifications', '/support']) {
      await page.goto(`${ADMIN}${path}`);
      // Signed out on the admin host, every unknown path ends at the admin sign-in or a 404,
      // never at an employer page.
      await expect(page.getByRole('heading', { name: /analytics|notifications|help & support/i })).toHaveCount(0);
    }
  });
});
