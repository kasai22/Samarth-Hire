#!/usr/bin/env node
/**
 * Checks that te.json has exactly the same keys as en.json.
 *  - Missing or extra keys → fail (always).
 *  - Keys whose Telugu value is null are "pending native review" (D-43): reported;
 *    with --strict (go-live gate) they fail too.
 * Telugu is machine-drafted for now (D-70, amends D-43); every string still needs native review before
 * release — tracked in packages/i18n/TELUGU_REVIEW.md.
 * The admin console is operated by Samarth staff in English (D-111): null Telugu under `admin.*` is
 * allowed even with --strict, because no candidate or employer ever sees those strings.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'packages', 'i18n', 'messages');
const strict = process.argv.includes('--strict');
const en = JSON.parse(readFileSync(join(dir, 'en.json'), 'utf8'));
const te = JSON.parse(readFileSync(join(dir, 'te.json'), 'utf8'));

function flatten(obj, prefix = '', out = new Map()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object') flatten(v, key, out);
    else out.set(key, v);
  }
  return out;
}

const enKeys = flatten(en);
const teKeys = flatten(te);
const missing = [...enKeys.keys()].filter((k) => !teKeys.has(k));
const extra = [...teKeys.keys()].filter((k) => !enKeys.has(k));
const emptyEn = [...enKeys].filter(([, v]) => typeof v !== 'string' || v.trim() === '').map(([k]) => k);
const ENGLISH_ONLY = ['admin.'];
const englishOnly = (k) => ENGLISH_ONLY.some((p) => k.startsWith(p));
const pending = [...teKeys].filter(([k, v]) => v === null && !englishOnly(k)).map(([k]) => k);
const adminEnglish = [...teKeys].filter(([k, v]) => v === null && englishOnly(k)).length;
const badTe = [...teKeys].filter(([, v]) => v !== null && (typeof v !== 'string' || v.trim() === '')).map(([k]) => k);

let failed = false;
const report = (label, list) => {
  if (!list.length) return;
  failed = true;
  console.error(`✗ ${label} (${list.length}):\n  ${list.join('\n  ')}`);
};
report('keys missing from te.json', missing);
report('keys in te.json but not en.json', extra);
report('empty English strings', emptyEn);
report('Telugu values must be a non-empty string or null (pending review)', badTe);

if (pending.length) {
  const line = `${pending.length}/${enKeys.size} Telugu strings pending native review (fallback: English).`;
  if (strict) {
    failed = true;
    console.error(`✗ ${line}`);
  } else console.warn(`! ${line} Run with --strict for the go-live gate.`);
}
if (adminEnglish) console.log(`  ${adminEnglish} admin console strings are English-only (D-111).`);
if (failed) process.exit(1);
console.log(`✓ i18n catalogs have matching keys (${enKeys.size} keys)`);
