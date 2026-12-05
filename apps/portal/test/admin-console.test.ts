import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_STATUSES,
  ACTOR_KINDS,
  COMPANY_ROLES,
  FULFILMENT_STATUSES,
  JOB_STATUSES,
  ORDER_EXCEPTIONS,
  ORDER_STATUSES,
  REPORT_STATUSES,
  REPORT_TARGETS,
  USER_ROLES,
  VERIFICATION_STATES,
} from '@samarth/shared';
import en from '../../../packages/i18n/messages/en.json';
import {
  ADMIN_OPS,
  asOpError,
  isConsoleBack,
  MODERATION_REASONS,
  OP_ERRORS,
  paiseToRupees,
  parseAdminOp,
  REPORT_REASONS,
  rpcErrorCode,
  rupeesToPaise,
  statusTone,
} from '@/lib/admin-ops';

const ID = '7d4f9c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f';
const ID2 = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const get = (fields: Record<string, string>) => (k: string) => fields[k] ?? null;

describe('admin console operations registry', () => {
  it('maps a form to exactly one allow-listed RPC with typed arguments', () => {
    expect(
      parseAdminOp(get({ op: 'company_status', id: ID, action: 'suspend', reason: ' Fake listings ', back: `/employers/${ID}` })),
    ).toEqual({
      ok: true,
      op: 'company_status',
      fn: 'admin_set_company_status',
      args: { p_company: ID, p_action: 'suspend', p_reason: 'Fake listings', p_report: null },
      back: `/employers/${ID}`,
      gateway: false,
    });
  });

  it('refuses unknown operations and lets no form pick the function', () => {
    expect(parseAdminOp(get({ op: 'admin_set_company_status', id: ID }))).toMatchObject({ ok: false, error: 'invalid_request' });
    expect(parseAdminOp(get({ op: '__proto__' }))).toMatchObject({ ok: false });
    expect(parseAdminOp(get({ op: 'toString' }))).toMatchObject({ ok: false });
    expect(parseAdminOp(get({ op: 'company_status', fn: 'exec_sql', id: ID, action: 'suspend', reason: 'x' }))).toMatchObject({
      ok: true,
      fn: 'admin_set_company_status',
    });
  });

  it('refuses values outside the allow-list and malformed ids', () => {
    expect(parseAdminOp(get({ op: 'company_status', id: ID, action: 'delete', reason: 'r' }))).toMatchObject({
      ok: false,
      error: 'invalid_request',
    });
    expect(parseAdminOp(get({ op: 'company_status', id: 'not-a-uuid', action: 'suspend' }))).toMatchObject({ ok: false });
    expect(parseAdminOp(get({ op: 'company_status', id: ID, action: 'suspend', reason: 'r', report: 'x' }))).toMatchObject({
      ok: false,
    });
    expect(parseAdminOp(get({ op: 'note_add', target_type: 'admin', id: ID, note: 'n' }))).toMatchObject({ ok: false });
    expect(parseAdminOp(get({ op: 'note_add', target_type: 'job', id: ID, note: 'x'.repeat(2001) }))).toMatchObject({
      ok: false,
      error: 'too_long',
    });
  });

  it('only returns to console paths on the same host', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/candidates/../x', '/jobs?x=1', '/a/b/c', 'javascript:alert(1)']) {
      expect(isConsoleBack(bad), bad).toBe(false);
      const r = parseAdminOp(get({ op: 'report_update', id: ID, action: 'investigate', back: bad }));
      expect(r.back).toBe('/reports');
    }
    for (const ok of ['/', '/reports', `/reports/${ID}`, '/data-requests']) expect(isConsoleBack(ok), ok).toBe(true);
  });

  it('converts refund amounts in rupees to whole paise and refuses anything else', () => {
    expect(rupeesToPaise('399')).toBe(39900);
    expect(rupeesToPaise('1,499.5')).toBe(149950);
    expect(rupeesToPaise('0.01')).toBe(1);
    for (const bad of ['', '0', '-5', '1e3', '12.345', 'abc', '99999999']) expect(rupeesToPaise(bad), bad).toBeNull();
    expect(parseAdminOp(get({ op: 'refund_request', id: ID, amount: '470.82', reason: 'Duplicate payment', revoke_credits: 'on' }))).toMatchObject({
      ok: true,
      args: { p_order: ID, p_amount_paise: 47082, p_reason: 'Duplicate payment', p_revoke_credits: true },
    });
    expect(parseAdminOp(get({ op: 'refund_request', id: ID, amount: 'lots', reason: 'r' }))).toMatchObject({
      ok: false,
      error: 'amount_invalid',
    });
    expect(paiseToRupees(39900)).toBe('₹399');
    expect(paiseToRupees(47082)).toBe('₹470.82');
    expect(paiseToRupees(null)).toBe('₹0');
  });

  it('marks only refund approval and retry as gateway steps', () => {
    const gateway = Object.entries(ADMIN_OPS)
      .filter(([, s]) => 'gateway' in s && s.gateway)
      .map(([k]) => k);
    expect(gateway.sort()).toEqual(['refund_retry', 'refund_review']);
    expect(parseAdminOp(get({ op: 'refund_review', id: ID, action: 'approve', reason: 'Per policy 4.2' }))).toMatchObject({
      ok: true,
      gateway: true,
    });
  });

  it('drops the moderation reason when a job is reinstated', () => {
    expect(
      parseAdminOp(get({ op: 'job_moderate', id: ID, action: 'reinstate', reason_code: 'scam_suspected', reason: 'Cleared', report: ID2 })),
    ).toMatchObject({ ok: true, args: { p_reason_code: null, p_report: ID2 } });
    expect(parseAdminOp(get({ op: 'job_moderate', id: ID, action: 'suspend', reason_code: 'scam_suspected', reason: 'Checks' }))).toMatchObject({
      ok: true,
      args: { p_reason_code: 'scam_suspected' },
    });
  });

  it('turns RPC refusals into known messages', () => {
    expect(rpcErrorCode({ error: 'validation', fields: { reason: 'required' } })).toBe('reason_required');
    expect(rpcErrorCode({ error: 'validation', fields: { amount: 'over_cap' } })).toBe('amount_over_cap');
    expect(rpcErrorCode({ error: 'validation', fields: { amount: 'too_small' } })).toBe('amount_too_small');
    expect(rpcErrorCode({ error: 'erasure_not_done' })).toBe('erasure_not_done');
    expect(rpcErrorCode({ error: 'something new' })).toBe('unknown');
    expect(asOpError('<script>')).toBe('unknown');
    expect(statusTone('suspended')).toBe('rejected');
    expect(statusTone('verified')).toBe('active');
  });
});

// The console is English-only (D-111) and looks labels up from codes the database returns, so its
// keys are built at runtime; this checks every one of them exists in en.json.
describe('admin console strings', () => {
  const has = (key: string) =>
    key.split('.').reduce<unknown>((o, p) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[p] : undefined), en) !==
    undefined;
  const missing = (keys: readonly string[]) => keys.filter((k) => !has(k));

  it('has every literal key the console pages use', () => {
    const root = fileURLToPath(new URL('../src/', import.meta.url));
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.tsx')) files.push(p);
      }
    };
    walk(join(root, 'app/admin/(console)'));
    files.push(join(root, 'features/admin/console.tsx'));
    const keys = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) keys.add(m[1]!);
    }
    expect(keys.size).toBeGreaterThan(300);
    expect(missing([...keys])).toEqual([]);
  });

  it('has a label for every code the database can return', () => {
    const statuses = [
      ...ACCOUNT_STATUSES,
      ...JOB_STATUSES,
      ...ORDER_STATUSES,
      ...VERIFICATION_STATES,
      ...REPORT_STATUSES,
      'in_progress',
      'completed',
      'requested',
      'processing',
      'processed',
      'captured',
      'replaced',
    ];
    expect(missing(statuses.map((s) => `admin.statuses.${s}`))).toEqual([]);
    expect(missing(MODERATION_REASONS.map((r) => `admin.jobs.modReason.${r}`))).toEqual([]);
    expect(missing(REPORT_REASONS.map((r) => `admin.reports.reason.${r}`))).toEqual([]);
    expect(missing(REPORT_TARGETS.map((r) => `admin.reports.targetType.${r}`))).toEqual([]);
    expect(missing(OP_ERRORS.map((e) => `admin.ops.errors.${e}`))).toEqual([]);
    expect(missing([...Object.keys(ADMIN_OPS), 'erasure', 'settings'].map((o) => `admin.ops.done.${o}`))).toEqual([]);
    expect(missing(ORDER_EXCEPTIONS.filter((e) => e !== 'none').map((e) => `admin.orders.exception.${e}`))).toEqual([]);
    expect(missing(ORDER_EXCEPTIONS.filter((e) => e !== 'none').map((e) => `admin.orders.exceptionHelp.${e}`))).toEqual([]);
    expect(missing(FULFILMENT_STATUSES.map((s) => `admin.orders.fulfilment.${s}`))).toEqual([]);
    expect(missing(USER_ROLES.map((r) => `admin.common.role.${r}`))).toEqual([]);
    expect(missing(ACTOR_KINDS.map((a) => `admin.common.actor.${a}`))).toEqual([]);
    expect(missing(COMPANY_ROLES.map((r) => `admin.employers.role.${r}`))).toEqual([]);
    expect(
      missing(['deletion', 'export', 'correction'].map((x) => `admin.dataRequests.type.${x}`)),
    ).toEqual([]);
  });
});
