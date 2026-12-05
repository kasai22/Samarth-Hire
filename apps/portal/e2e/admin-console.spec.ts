import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Release Phase 1 admin console: every section is gated by the admin sign-in, the admin-only file
// routes refuse anything but a same-origin POST, and none of it is served on the employer host.
const SECTIONS = ['/candidates', '/employers', '/jobs', '/reports', '/orders', '/refunds', '/data-requests', '/audit', '/settings'];
const ID = '7d4f9c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f';

test.describe('admin console', () => {
  test('sends signed-out visitors on every console section to the admin sign-in', async ({ page }) => {
    for (const path of [...SECTIONS, `/candidates/${ID}`, `/orders/${ID}`]) {
      await page.goto(`${ADMIN}${path}`);
      await expect(page, path).toHaveURL(`${ADMIN}/login`);
    }
  });

  test('removed placeholder sections are not served', async ({ page }) => {
    for (const path of ['/analytics', '/taxonomy', '/content']) {
      const res = await page.goto(`${ADMIN}${path}`);
      expect(res?.status(), path).toBe(404);
    }
  });

  test('admin CV and data export routes refuse GET and cross-site POST', async ({ request }) => {
    // The Node request client can't resolve admin.localhost, so address the server by port and
    // name the admin host in the Host header (which is what the host split reads).
    const host = new URL(ADMIN).host;
    for (const path of ['/api/v1/admin/cv', '/api/v1/admin/data-requests/export']) {
      const get = await request.get(`${APP}${path}`, { headers: { host }, maxRedirects: 0 });
      expect(get.status(), path).toBe(405);
      const cross = await request.post(`${APP}${path}`, {
        headers: { host, origin: 'https://evil.example' },
        form: { id: ID, fileId: ID, candidateId: ID, reason: 'cross-site attempt' },
        maxRedirects: 0,
      });
      expect(cross.status(), path).toBe(403);
      const noOrigin = await request.post(`${APP}${path}`, { headers: { host }, form: { id: ID }, maxRedirects: 0 });
      expect(noOrigin.status(), path).toBe(403);
    }
  });

  test('console sections and admin routes are not served on the employer host', async ({ request }) => {
    // Unknown employer-host pages go through the employer gate (sign-in) and never render the console.
    for (const path of ['/refunds', '/audit', '/data-requests']) {
      const res = await request.get(`${APP}${path}`, { maxRedirects: 0 });
      expect([307, 404], path).toContain(res.status());
      if (res.status() === 307) expect(res.headers().location, path).toMatch(/^\/login/);
    }
    for (const path of ['/api/v1/admin/cv', '/api/v1/admin/data-requests/export']) {
      expect((await request.post(`${APP}${path}`, { maxRedirects: 0 })).status(), path).toBe(404);
    }
  });
});
