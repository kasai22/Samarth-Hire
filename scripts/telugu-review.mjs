#!/usr/bin/env node
// Telugu review workflow (D-70). Every Telugu string is a machine draft until a native speaker
// reviews it; this tool never marks anything as reviewed on its own.
//
//   node scripts/telugu-review.mjs export [--out Docs/release/telugu-review]
//       Writes one CSV per surface (UTF-8 with BOM, opens in Excel / Google Sheets) listing every key
//       with its English source, the Telugu draft and its placeholders. Reviewers fill in
//       `verdict` (ok | fix | unclear), `corrected_telugu` and `notes`.
//   node scripts/telugu-review.mjs import <file.csv> --reviewer "Full name" [--dry-run]
//       Applies `fix` rows to messages/te.json (placeholders must match the English exactly) and
//       records ok/fix verdicts with the reviewer's name and date in te-review-status.json.
//   node scripts/telugu-review.mjs status [--strict]
//       Reports reviewed / pending / stale (English or Telugu changed after review) per surface.
//       --strict exits 1 unless every key on a user-facing surface is reviewed (release gate).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EN_PATH = join(ROOT, 'packages/i18n/messages/en.json');
const TE_PATH = join(ROOT, 'packages/i18n/messages/te.json');
const STATUS_PATH = join(ROOT, 'packages/i18n/te-review-status.json');
const COLUMNS = ['key', 'surface', 'priority', 'english', 'telugu_draft', 'placeholders', 'verdict', 'corrected_telugu', 'notes'];

/** Which product surface a key belongs to. The admin console is English-only (D-111). */
export function surfaceOf(key) {
  const [top, second] = key.split('.');
  if (top === 'admin') return 'admin';
  if (top === 'employee' || top === 'onboarding' || top === 'welcome') return 'candidate-app';
  if (top === 'notifications') {
    if (second.startsWith('admin_')) return 'admin';
    if (/^(application_|job_alert|referral_|reward_|payout_)/.test(second)) return 'candidate-app';
    return 'employer-portal';
  }
  if (top === 'employer' || top === 'billing' || top === 'shell' || top === 'email') return 'employer-portal';
  if (top === 'auth') return second === 'otp' || second === 'phone' ? 'candidate-app' : 'employer-portal';
  return 'shared';
}

const PRIORITY = { 'candidate-app': 'P1', shared: 'P1', 'employer-portal': 'P2', admin: 'not-needed' };
export const USER_FACING = ['candidate-app', 'shared', 'employer-portal'];

export function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

/**
 * ICU argument names used anywhere in a message: "{job}" → job; "{count, plural, one {# in {city}}}"
 * → count, city. Branch selectors (one, other, morning…) and "#" are not arguments; '{…}' is literal.
 */
export function placeholders(text) {
  if (typeof text !== 'string') return [];
  const names = new Set();
  let i = 0;
  const skipWs = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  // Parses message text until an unmatched "}" (or the end); i ends on that "}".
  const message = () => {
    while (i < text.length && text[i] !== '}') {
      if (text[i] === "'" && (text[i + 1] === '{' || text[i + 1] === '}')) {
        const close = text.indexOf("'", i + 1);
        i = close < 0 ? text.length : close + 1;
      } else if (text[i] === '{') {
        i++;
        argument();
      } else i++;
    }
  };
  // After "{": name [, type [, style | branches]] "}".
  const argument = () => {
    skipWs();
    const m = /^[A-Za-z_][\w]*/.exec(text.slice(i));
    if (m) {
      names.add(m[0]);
      i += m[0].length;
    }
    skipWs();
    if (text[i] === ',') {
      i++;
      skipWs();
      const type = /^\w+/.exec(text.slice(i))?.[0] ?? '';
      i += type.length;
      skipWs();
      if (text[i] === ',') i++;
      if (type === 'plural' || type === 'select' || type === 'selectordinal') {
        // Branches: selector {message} … ; offset:n is allowed before the first branch.
        while (i < text.length && text[i] !== '}') {
          if (text[i] === '{') {
            i++;
            message();
            i++; // the branch's "}"
          } else i++;
        }
      } else {
        while (i < text.length && text[i] !== '}') i++; // number/date style
      }
    }
    i++; // the argument's "}"
  };
  message();
  return [...names].sort();
}

const fingerprint = (en, te) => createHash('sha256').update(`${en}\u0000${te}`).digest('hex').slice(0, 16);

export function csvEscape(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV (quoted fields may contain commas, quotes and newlines). Strips a UTF-8 BOM. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f !== ''));
}

function setDeep(obj, key, value) {
  const parts = key.split('.');
  let o = obj;
  for (const p of parts.slice(0, -1)) o = o[p] ??= {};
  o[parts.at(-1)] = value;
}

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p, v) => writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`, 'utf8');
const loadStatus = () => (existsSync(STATUS_PATH) ? readJson(STATUS_PATH) : { reviews: {} });

export function reviewState(key, en, te, status) {
  if (typeof te !== 'string') return 'missing';
  const r = status.reviews[key];
  if (!r) return 'pending';
  return r.fingerprint === fingerprint(en, te) ? 'reviewed' : 'stale';
}

function cmdExport(args) {
  const outDir = resolve(ROOT, args.out ?? 'Docs/release/telugu-review');
  const en = flatten(readJson(EN_PATH));
  const te = flatten(readJson(TE_PATH));
  const status = loadStatus();
  const bySurface = {};
  for (const [key, english] of Object.entries(en)) {
    const surface = surfaceOf(key);
    if (surface === 'admin') continue;
    const state = reviewState(key, english, te[key], status);
    if (state === 'reviewed' && !args.all) continue;
    (bySurface[surface] ??= []).push([
      key,
      surface,
      PRIORITY[surface],
      english,
      te[key] ?? '',
      placeholders(english).join(' '),
      '',
      '',
      state === 'stale' ? 'Changed since the last review' : state === 'missing' ? 'No Telugu draft yet' : '',
    ]);
  }
  mkdirSync(outDir, { recursive: true });
  const counts = {};
  for (const [surface, rows] of Object.entries(bySurface)) {
    const body = [COLUMNS, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
    writeFileSync(join(outDir, `${surface}.csv`), `﻿${body}\r\n`, 'utf8');
    counts[surface] = rows.length;
  }
  console.log(`Wrote ${outDir}:`, counts);
}

function cmdImport(file, args) {
  if (!file) throw new Error('import needs a CSV file');
  const reviewer = (args.reviewer ?? '').trim();
  if (reviewer.length < 3) throw new Error('--reviewer "Full name" is required: reviews are attributed');
  const rows = parseCsv(readFileSync(resolve(file), 'utf8'));
  const header = rows.shift() ?? [];
  const col = Object.fromEntries(COLUMNS.map((c) => [c, header.indexOf(c)]));
  for (const c of ['key', 'verdict', 'corrected_telugu']) if (col[c] < 0) throw new Error(`missing column ${c}`);
  const enTree = readJson(EN_PATH);
  const teTree = readJson(TE_PATH);
  const en = flatten(enTree);
  const status = loadStatus();
  const today = new Date().toISOString().slice(0, 10);
  const result = { ok: 0, fixed: 0, unclear: 0, skipped: 0, errors: [] };
  for (const r of rows) {
    const key = r[col.key];
    const verdict = (r[col.verdict] ?? '').trim().toLowerCase();
    if (!verdict) {
      result.skipped++;
      continue;
    }
    if (!(key in en)) {
      result.errors.push(`${key}: unknown key`);
      continue;
    }
    if (verdict === 'unclear') {
      result.unclear++;
      continue;
    }
    let te = flatten(teTree)[key];
    if (verdict === 'fix') {
      const corrected = (r[col.corrected_telugu] ?? '').trim();
      if (!corrected) {
        result.errors.push(`${key}: verdict "fix" needs corrected_telugu`);
        continue;
      }
      const want = placeholders(en[key]).join(' ');
      const got = placeholders(corrected).join(' ');
      if (want !== got) {
        result.errors.push(`${key}: placeholders must be [${want}], found [${got}]`);
        continue;
      }
      setDeep(teTree, key, corrected);
      te = corrected;
      result.fixed++;
    } else if (verdict === 'ok') {
      if (typeof te !== 'string') {
        result.errors.push(`${key}: no Telugu text to approve`);
        continue;
      }
      result.ok++;
    } else {
      result.errors.push(`${key}: verdict must be ok, fix or unclear`);
      continue;
    }
    status.reviews[key] = { verdict, reviewer, date: today, fingerprint: fingerprint(en[key], te) };
  }
  if (!args['dry-run']) {
    writeJson(TE_PATH, teTree);
    writeJson(STATUS_PATH, status);
  }
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length) process.exitCode = 1;
}

export function summarize(enFlat, teFlat, status) {
  const summary = {};
  for (const [key, english] of Object.entries(enFlat)) {
    const surface = surfaceOf(key);
    const s = (summary[surface] ??= { total: 0, reviewed: 0, pending: 0, stale: 0, missing: 0 });
    s.total++;
    s[reviewState(key, english, teFlat[key], status)]++;
  }
  return summary;
}

/** User-facing keys not (or no longer) approved by a native reviewer: the release gate fails above 0. */
export function unreviewedUserFacing(summary) {
  return USER_FACING.reduce((n, s) => n + (summary[s] ? summary[s].total - summary[s].reviewed : 0), 0);
}

/** The release gate's summary from the files on disk (this tool's status and i18n-check --strict). */
export function reviewSummaryFromDisk() {
  return summarize(flatten(readJson(EN_PATH)), flatten(readJson(TE_PATH)), loadStatus());
}

function cmdStatus(args) {
  const summary = reviewSummaryFromDisk();
  console.table(summary);
  console.log('Admin console strings are English-only (D-111) and need no Telugu review.');
  if (args.strict) {
    const open = unreviewedUserFacing(summary);
    if (open > 0) {
      console.error(`Telugu review incomplete: ${open} user-facing strings not reviewed by a native speaker.`);
      process.exitCode = 1;
    }
  }
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const name = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[name] = next;
        i++;
      } else args[name] = true;
    } else args._.push(a);
  }
  return args;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  const [cmd, file] = args._;
  try {
    if (cmd === 'export') cmdExport(args);
    else if (cmd === 'import') cmdImport(file, args);
    else if (cmd === 'status') cmdStatus(args);
    else {
      console.error('usage: telugu-review.mjs export | import <file.csv> --reviewer "Name" | status [--strict]');
      process.exitCode = 2;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
