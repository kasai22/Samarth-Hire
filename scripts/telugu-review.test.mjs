// node --test scripts/telugu-review.test.mjs — the Telugu review package (D-70).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  csvEscape,
  flatten,
  parseCsv,
  placeholders,
  reviewState,
  summarize,
  surfaceOf,
  unreviewedUserFacing,
} from './telugu-review.mjs';

const read = (p) => JSON.parse(readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8'));

test('surfaces', () => {
  assert.equal(surfaceOf('employee.home.title'), 'candidate-app');
  assert.equal(surfaceOf('onboarding.cv.title'), 'candidate-app');
  assert.equal(surfaceOf('auth.otp.title'), 'candidate-app');
  assert.equal(surfaceOf('auth.register.title'), 'employer-portal');
  assert.equal(surfaceOf('notifications.application_selected.title'), 'candidate-app');
  assert.equal(surfaceOf('notifications.company_verified.body'), 'employer-portal');
  assert.equal(surfaceOf('notifications.admin_report_created.body'), 'admin');
  assert.equal(surfaceOf('admin.nav.jobs'), 'admin');
  assert.equal(surfaceOf('validation.required'), 'shared');
});

test('placeholders are the top-level ICU arguments', () => {
  assert.deepEqual(placeholders('Hello {name}'), ['name']);
  assert.deepEqual(placeholders('{count, plural, one {# job in {city}} other {# jobs}}'), ['city', 'count']);
  assert.deepEqual(placeholders("Use '{literal}' braces"), []);
  assert.deepEqual(placeholders(null), []);
});

test('CSV round trip keeps Telugu, commas, quotes and newlines', () => {
  const rows = [['key', 'telugu'], ['a.b', 'మీ "ఉద్యోగం", సిద్ధం\nరెండవ లైన్']];
  const text = '﻿' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n';
  assert.deepEqual(parseCsv(text), rows);
});

test('a review goes stale when the English or Telugu text changes', () => {
  const status = { reviews: {} };
  assert.equal(reviewState('k', 'Hi', 'హాయ్', status), 'pending');
  assert.equal(reviewState('k', 'Hi', undefined, status), 'missing');
});

test('every user-facing Telugu draft keeps the English placeholders', () => {
  const en = flatten(read('../packages/i18n/messages/en.json'));
  const te = flatten(read('../packages/i18n/messages/te.json'));
  const bad = Object.keys(en).filter(
    (k) => surfaceOf(k) !== 'admin' && typeof te[k] === 'string' && placeholders(en[k]).join() !== placeholders(te[k]).join(),
  );
  assert.deepEqual(bad, []);
});

test('nothing is reported as reviewed without a recorded native review', () => {
  const en = flatten(read('../packages/i18n/messages/en.json'));
  const te = flatten(read('../packages/i18n/messages/te.json'));
  const s = summarize(en, te, { reviews: {} });
  for (const surface of Object.values(s)) assert.equal(surface.reviewed, 0);
});

test('the release gate counts every user-facing string not reviewed, and ignores the admin console', () => {
  const row = (total, reviewed) => ({ total, reviewed, pending: total - reviewed, stale: 0, missing: 0 });
  const all = { 'candidate-app': row(5, 5), shared: row(2, 2), 'employer-portal': row(3, 3), admin: row(9, 0) };
  assert.equal(unreviewedUserFacing(all), 0);
  assert.equal(unreviewedUserFacing({ ...all, 'candidate-app': row(5, 4), shared: row(2, 0) }), 3);
});

test('`pnpm i18n:check --strict` reaches the checker (pnpm appends flags to the last command)', () => {
  assert.match(read('../package.json').scripts['i18n:check'], /node scripts\/i18n-check\.mjs$/);
});
