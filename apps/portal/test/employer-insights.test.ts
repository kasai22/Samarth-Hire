// Release Phase 2: employer dashboard and analytics helpers (E3/E7), the notifications inbox and
// the Support page configuration. Pure code only; the SQL is covered in packages/db-tests.
import { describe, expect, it } from 'vitest';
import { createTranslator } from 'use-intl/core';
import en from '../../../packages/i18n/messages/en.json';
import te from '../../../packages/i18n/messages/te.json';
import { parseServerEnv } from '@/lib/env';
import { barPercents, durationParts, monthLabel, rate } from '@/lib/insights';
import { employerNavFor } from '@/lib/nav';
import { notificationValues, parseNotificationIds, safeNotificationLink } from '@/lib/notifications';

describe('analytics metrics keep "not available" apart from zero', () => {
  it('rate', () => {
    expect(rate(null, 10)).toEqual({ kind: 'unavailable' });
    expect(rate(3, undefined)).toEqual({ kind: 'unavailable' });
    expect(rate(0, 0)).toEqual({ kind: 'empty' });
    expect(rate(1, 3)).toEqual({ kind: 'value', value: 33.3 });
    expect(rate(0, 5)).toEqual({ kind: 'value', value: 0 });
    // A part larger than the whole (e.g. views counted after applications) never exceeds 100%.
    expect(rate(12, 10)).toEqual({ kind: 'value', value: 100 });
  });

  it('durations read naturally', () => {
    expect(durationParts(0)).toEqual({ unit: 'minutes', value: 1 });
    expect(durationParts(0.75)).toEqual({ unit: 'minutes', value: 45 });
    expect(durationParts(6.54)).toEqual({ unit: 'hours', value: 6.5 });
    expect(durationParts(47.9)).toEqual({ unit: 'hours', value: 47.9 });
    expect(durationParts(72)).toEqual({ unit: 'days', value: 3 });
  });

  it('bars scale to the largest value and show a sliver for any non-zero value', () => {
    expect(barPercents([10, 5, 0, null])).toEqual([100, 50, 0, 0]);
    expect(barPercents([1000, 1])).toEqual([100, 1]);
    expect(barPercents([0, 0])).toEqual([0, 0]);
    expect(barPercents([])).toEqual([]);
  });

  it('month labels', () => {
    expect(monthLabel('2026-11')).toMatch(/Nov.*2026/);
    expect(monthLabel('bad')).toBe('bad');
  });
});

describe('notifications inbox', () => {
  it('fills every placeholder and converts paise to rupees', () => {
    const v = notificationValues({ amount_paise: 47082, order_number: 'SAM-1' });
    expect(v.amount).toBe('₹470.82');
    expect(v.order_number).toBe('SAM-1');
    expect(v.job).toBe('');
    expect(notificationValues({ amount: 20 }).amount).toBe('₹20');
    expect(notificationValues({ job_title: 'Cook' }).job).toBe('Cook');
    expect(notificationValues({ date: '2026-12-31' }).date).toMatch(/2026/);
    expect(notificationValues({ count: '3.9' }).count).toBe(3);
    expect(String(notificationValues({ reason: 'x'.repeat(500) }).reason)).toHaveLength(160);
    expect(notificationValues(null).company_name).toBe('');
  });

  it('every notification type renders in both languages without a missing placeholder', () => {
    const types = Object.keys(en.notifications);
    expect(types.length).toBeGreaterThan(30);
    for (const [locale, messages] of [['en', en], ['te', te]] as const) {
      const errors: string[] = [];
      const t = createTranslator({ locale, messages, onError: (e) => errors.push(e.message) }) as unknown as (
        k: string,
        v: Record<string, string | number>,
      ) => string;
      for (const type of types) {
        const values = notificationValues({ job: 'Cook', amount_paise: 39900, count: 2, credits: 1, date: '2026-12-31' });
        expect(t(`notifications.${type}.title`, values)).not.toMatch(/[{}]/);
        expect(t(`notifications.${type}.body`, values)).not.toMatch(/[{}]/);
      }
      expect(errors).toEqual([]);
    }
  });

  it('follows in-app links only', () => {
    expect(safeNotificationLink('/jobs/2b7c1e2a-0000-4000-8000-000000000001')).toBe('/jobs/2b7c1e2a-0000-4000-8000-000000000001');
    expect(safeNotificationLink('/applicants?status=new')).toBe('/applicants?status=new');
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'jobs', '', null, 42]) {
      expect(safeNotificationLink(bad)).toBeNull();
    }
  });

  it('accepts only UUID ids, deduplicated and capped', () => {
    const id = '2b7c1e2a-0000-4000-8000-000000000001';
    expect(parseNotificationIds([id, id, 'nope', "'; drop"])).toEqual([id]);
    const many = Array.from({ length: 80 }, (_, i) => `2b7c1e2a-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(parseNotificationIds(many)).toHaveLength(50);
    expect(parseNotificationIds(many, 1)).toHaveLength(1);
  });
});

describe('employer navigation (Phase 2)', () => {
  const hrefs = (p: Parameters<typeof employerNavFor>[0]) => {
    const n = employerNavFor(p);
    return [...n.main, ...n.account].map((i) => i.href);
  };
  it('Analytics is for analytics.view; Notifications and Support are for every member', () => {
    expect(hrefs(['analytics.view'])).toContain('/analytics');
    expect(hrefs(['applications.view_assigned'])).not.toContain('/analytics');
    expect(hrefs([])).toEqual(expect.arrayContaining(['/dashboard', '/notifications', '/support']));
  });
});

describe('support contact configuration', () => {
  it('accepts a support email and phone, and rejects malformed ones', () => {
    const env = parseServerEnv({ SUPPORT_EMAIL: 'help@example.com', SUPPORT_PHONE: '+91 40 1234 5678' });
    expect(env.SUPPORT_EMAIL).toBe('help@example.com');
    expect(() => parseServerEnv({ SUPPORT_EMAIL: 'not an email' })).toThrow(/SUPPORT_EMAIL/);
    expect(() => parseServerEnv({ SUPPORT_PHONE: 'call us' })).toThrow(/SUPPORT_PHONE/);
    expect(parseServerEnv({ SUPPORT_EMAIL: '' }).SUPPORT_EMAIL).toBeUndefined();
  });
});
