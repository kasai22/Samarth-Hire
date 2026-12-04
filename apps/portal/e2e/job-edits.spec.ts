import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// D-98: the job-edit review queue belongs to the admin console only. Review decisions, locks,
// pausing and notifications are covered end to end by the database suite (job-revisions.test.ts).
test.describe('job edit moderation', () => {
  const id = '00000000-0000-4000-8000-000000000000';

  test('the review queue and detail need an admin session', async ({ page }) => {
    for (const path of ['/job-edits', '/job-edits?filter=minor', `/job-edits/${id}`]) {
      await page.goto(`${ADMIN}${path}`);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });

  test('the review queue does not exist on the app host', async ({ page }) => {
    for (const path of ['/admin/job-edits', `/admin/job-edits/${id}`]) {
      const res = await page.goto(`${APP}${path}`);
      expect(res?.status(), path).toBe(404);
    }
  });

  test('editing a job needs an employer session', async ({ page }) => {
    await page.goto(`${APP}/jobs/${id}/edit`);
    await expect(page).toHaveURL(/\/login/);
  });
});
