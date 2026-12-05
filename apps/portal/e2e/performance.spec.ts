import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Release Phase 6: page-weight and timing budgets for the pages a new employer or the Admin sees
// first. Measured on the production build (`next start`, compression on) from the browser's
// Resource Timing entries, so the numbers are bytes over the wire. Budgets are set with headroom
// above the measured values in Docs/release/QA_REPORT.md; a regression past them fails the test.
const PAGES: [string, string][] = [
  ['app sign-in', `${APP}/login`],
  ['app register', `${APP}/register`],
  ['admin sign-in', `${ADMIN}/login`],
];

const BUDGET = {
  scriptKb: 200, // compressed JavaScript per page (measured 161 KB)
  totalKb: 320, // every request of the page, compressed (measured 253 KB)
  requests: 30, // measured 17-19
  domContentLoadedMs: 2_500, // local production build; a regression guard, not a field metric
};

for (const [name, url] of PAGES) {
  test(`${name} stays within the page-weight budget`, async ({ page }) => {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    const m = await page.evaluate(() => {
      const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
      const size = (e: PerformanceResourceTiming) => e.encodedBodySize || e.transferSize;
      const scripts = res.filter((e) => e.initiatorType === 'script' || /\.js(\?|$)/.test(e.name));
      return {
        scriptBytes: scripts.reduce((s, e) => s + size(e), 0),
        totalBytes:
          res.reduce((s, e) => s + size(e), 0) + (nav.encodedBodySize || nav.transferSize),
        requests: res.length + 1,
        dcl: nav.domContentLoadedEventEnd - nav.startTime,
      };
    });
    console.log(
      `${name}: js ${(m.scriptBytes / 1024).toFixed(1)} KB, total ${(m.totalBytes / 1024).toFixed(1)} KB, ${m.requests} requests, DCL ${Math.round(m.dcl)} ms`,
    );
    expect(m.scriptBytes / 1024).toBeLessThan(BUDGET.scriptKb);
    expect(m.totalBytes / 1024).toBeLessThan(BUDGET.totalKb);
    expect(m.requests).toBeLessThan(BUDGET.requests);
    expect(m.dcl).toBeLessThan(BUDGET.domContentLoadedMs);
  });
}
