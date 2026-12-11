import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Enterprise E6: applicant tracking pages need an employer session; the CV route is POST-only,
// same-origin only, never signs a link without an authorised employer, and does not exist on the
// admin host. (Real applicant journeys need accounts on the hosted dev project, D-89; the database
// suite covers scope, pipeline, notes, interviews and CV logging.)
const ID = '00000000-0000-4000-8000-000000000000';

test.describe('applicant tracking', () => {
  test('applicant, detail and interview pages require sign-in', async ({ page }) => {
    for (const path of ['/applicants', `/applicants/${ID}`, '/applicants?status=shortlisted', '/interviews']) {
      await page.goto(`${APP}${path}`);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('the CV route refuses cross-site and origin-less posts', async ({ request }) => {
    for (const origin of ['https://evil.example', undefined]) {
      const res = await request.post(`${APP}/api/v1/files/cv`, {
        form: { applicationId: ID },
        headers: origin ? { origin } : {},
        maxRedirects: 0,
      });
      expect(res.status(), String(origin)).toBe(403);
    }
  });

  test('a signed-out CV request never reaches storage', async ({ request }) => {
    const res = await request.post(`${APP}/api/v1/files/cv`, {
      form: { applicationId: ID },
      headers: { origin: APP },
      maxRedirects: 0,
    });
    expect(res.status()).toBe(303);
    const location = res.headers()['location'] ?? '';
    // Same-host path only: sign-in, or back to the applicant with an explanation. Never a signed URL.
    expect(location).toMatch(/^\/(login|applicants\/)/);
    expect(location).not.toContain('token=');
  });

  test('the CV route has no GET (links cannot be shared or prefetched)', async ({ request }) => {
    const res = await request.get(`${APP}/api/v1/files/cv?applicationId=${ID}`, { maxRedirects: 0 });
    expect(res.status()).toBe(405);
  });

  test('applicant pages and the CV route do not exist on the admin host', async ({ page }) => {
    // The employer pages are never served there: the admin console has no catch-all section route
    // (release Phase 1), so they are plain 404s and never the employer sign-in.
    for (const path of ['/applicants', '/interviews']) {
      const res = await page.goto(`${ADMIN}${path}`);
      expect(res?.status(), path).toBe(404);
      await expect(page.getByText('Sign in to Samarth Hire for employers')).toHaveCount(0);
    }
    for (const path of [`/applicants/${ID}`, '/api/v1/files/cv']) {
      const res = await page.goto(`${ADMIN}${path}`);
      expect(res?.status(), path).toBe(404);
    }
  });
});
