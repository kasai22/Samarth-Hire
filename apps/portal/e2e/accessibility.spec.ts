import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Release Phase 6: automated WCAG 2.2 A/AA scan (axe-core) of every page reachable without a
// session, on both hosts. Serious and critical violations fail the test. Signed-in pages are
// covered by the manual checklist in Docs/release/QA_REPORT.md. The axe script is injected by the
// test runner, so this spec bypasses the page CSP (the CSP itself is tested in integrations.spec).
const axePath = require.resolve('axe-core/axe.min.js');
test.use({ bypassCSP: true });

const PAGES: [string, string][] = [
  ['app sign-in', `${APP}/login`],
  ['app register', `${APP}/register`],
  ['app forgot password', `${APP}/forgot-password`],
  ['app check email', `${APP}/check-email`],
  ['app not found', `${APP}/no-such-page/deeper`],
  ['admin sign-in', `${ADMIN}/login`],
  ['admin forgot password', `${ADMIN}/forgot-password`],
];

interface AxeViolation {
  id: string;
  impact: string | null;
  help: string;
  nodes: { target: string[] }[];
}

for (const [name, url] of PAGES) {
  test(`${name} has no serious accessibility violations`, async ({ page }) => {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await page.addScriptTag({ path: axePath });
    const { violations, passes } = await page.evaluate(async () => {
      const axe = (
        window as unknown as {
          axe: {
            run: (
              ctx: Document,
              o: object,
            ) => Promise<{ violations: AxeViolation[]; passes: unknown[] }>;
          };
        }
      ).axe;
      const r = await axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return {
        passes: r.passes.length,
        violations: r.violations.map((v) => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
        })),
      };
    });
    expect(passes).toBeGreaterThan(10); // the scan really ran
    const blocking = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    if (violations.length) console.log(name, JSON.stringify(violations));
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
  });
}
