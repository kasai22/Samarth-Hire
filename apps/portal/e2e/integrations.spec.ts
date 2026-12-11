import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Release Phase 4: per-request CSP on both hosts (and pages still run under it), and the
// integration endpoints stay off until configured.
test.describe('content security policy', () => {
  for (const [name, origin] of [
    ['app', APP],
    ['admin', ADMIN],
  ] as const) {
    test(`${name} host sends a nonce CSP and pages run without violations`, async ({ page }) => {
      const violations: string[] = [];
      page.on('console', (m) => {
        if (m.type() === 'error' && /Content[- ]Security[- ]Policy|Refused to/i.test(m.text())) violations.push(m.text());
      });
      const first = await page.goto(`${origin}/login`);
      const csp = first!.headers()['content-security-policy'] ?? '';
      expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{20,}' 'strict-dynamic'/);
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(csp).not.toContain('upgrade-insecure-requests'); // plain http in this test run
      if (name === 'admin') expect(csp).toContain("frame-src 'none'");
      else expect(csp).toContain('frame-src https://api.razorpay.com');
      // React hydrated: the page's client code ran under the policy.
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => document.querySelectorAll('script[nonce]').length)).toBeGreaterThan(0);
      const second = await page.goto(`${origin}/login`);
      expect(second!.headers()['content-security-policy']).not.toBe(csp); // fresh nonce per request
      expect(violations).toEqual([]);
    });
  }
});

test.describe('integration endpoints', () => {
  test('the Supabase send-SMS hook is off until SMS is configured, and app-host only', async ({ request }) => {
    const res = await request.post(`${APP}/api/v1/auth/send-sms`, { data: { user: { phone: '919999900001' }, sms: { otp: '123456' } } });
    expect(res.status()).toBe(503);
    expect(await res.text()).not.toContain('123456');
    const admin = await request.post(`${APP}/api/v1/auth/send-sms`, {
      headers: { host: new URL(ADMIN).host },
      data: {},
    });
    expect(admin.status()).toBe(404);
  });

  test('the MSG91 widget sign-in bridge is off until MSG91 is configured, and app-host only', async ({ request }) => {
    for (const step of ['arm', 'claim']) {
      const res = await request.post(`${APP}/api/v1/auth/msg91/${step}`, { data: { phone: '+919999900001', accessToken: 'a'.repeat(32) } });
      expect(res.status()).toBe(503);
      expect(await res.json()).toEqual({ error: 'not_configured' });
      const admin = await request.post(`${APP}/api/v1/auth/msg91/${step}`, { headers: { host: new URL(ADMIN).host }, data: {} });
      expect(admin.status()).toBe(404);
    }
  });

  test('the job runner is invisible without the scheduler secret', async ({ request }) => {
    for (const auth of [undefined, 'Bearer wrong-secret-wrong-secret-wrong-secret']) {
      const res = await request.post(`${APP}/api/v1/internal/run-jobs`, { headers: auth ? { authorization: auth } : {} });
      expect(res.status()).toBe(404);
    }
  });
});
