'use server';

import { navigateTo } from '@/lib/action-navigation';
import { isUuid, parseAdminOp, rpcErrorCode } from '@/lib/admin-ops';
import type { FormState } from '@/lib/forms';
import { adminActionContext, isRefused } from '@/server/admin';
import { eraseStorageAndSignIn, sendRefundToGateway, type GatewayRefund } from '@/server/admin-ops';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

// Admin console writes. Every call runs as the signed-in Admin (their aal2 JWT, never the service
// role) against one allow-listed RPC (lib/admin-ops.ts); the database re-checks the permission and
// state and writes the audit log. The outcome is shown on the page via ?done= / ?error= and the
// browser navigates there itself (admin-host actions never call redirect()).

type Result = { ok: boolean; error?: string; fields?: Record<string, string>; gateway?: GatewayRefund | null };

const outcome = (back: string, key: 'done' | 'error', value: string) =>
  navigateTo(`${back}${back.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`);

export async function adminOp(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await adminActionContext();
  if (isRefused(admin)) return admin;
  const parsed = parseAdminOp((k) => form.get(k));
  if (!parsed.ok) return outcome(parsed.back, 'error', parsed.error);
  const supabase = await userClient();
  if (!supabase) return outcome(parsed.back, 'error', 'unavailable');
  const { data, error } = await supabase.rpc(parsed.fn, parsed.args);
  if (error) {
    logger.error('admin.op_failed', { op: parsed.op, code: error.code });
    return outcome(parsed.back, 'error', error.code === '42501' ? 'forbidden' : 'unknown');
  }
  const r = data as Result;
  if (!r?.ok) return outcome(parsed.back, 'error', rpcErrorCode(r ?? {}));
  if (parsed.gateway && r.gateway) {
    const sent = await sendRefundToGateway(r.gateway);
    if (!sent) return outcome(parsed.back, 'error', 'gateway_failed');
  }
  const action = form.get('action');
  const doneKey = typeof action === 'string' && /^[a-z_]{2,30}$/.test(action) ? `${parsed.op}.${action}` : parsed.op;
  return outcome(parsed.back, 'done', doneKey);
}

/**
 * Controlled erasure for a deletion request (D-113): database redaction (admin_erase_candidate),
 * then CV objects and the sign-in (service role), then admin_finish_erasure. Safe to repeat: each
 * step is idempotent, so a failure part-way is finished by pressing the button again.
 */
export async function eraseCandidate(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await adminActionContext();
  if (isRefused(admin)) return admin;
  const id = form.get('id');
  const back = isUuid(id) ? `/data-requests/${id}` : '/data-requests';
  if (!isUuid(id) || form.get('confirm') !== 'on') return outcome(back, 'error', 'invalid_request');
  const supabase = await userClient();
  if (!supabase) return outcome(back, 'error', 'unavailable');
  const { data, error } = await supabase.rpc('admin_erase_candidate', { p_request: id });
  if (error) {
    logger.error('admin.erase_failed', { code: error.code });
    return outcome(back, 'error', error.code === '42501' ? 'forbidden' : 'unknown');
  }
  const r = data as Result & { user_id?: string; paths?: string[] };
  if (!r.ok || !r.user_id) return outcome(back, 'error', rpcErrorCode(r));
  const cleaned = await eraseStorageAndSignIn(r.user_id, r.paths ?? []);
  if (!cleaned.ok) return outcome(back, 'error', cleaned.error);
  const fin = await supabase.rpc('admin_finish_erasure', { p_request: id, p_files_removed: cleaned.removed });
  if (fin.error || !(fin.data as Result)?.ok) {
    return outcome(back, 'error', fin.error ? 'unknown' : rpcErrorCode(fin.data as Result));
  }
  return outcome(back, 'done', 'erasure');
}

/** Policy links and support contact (content.manage). Field names are allow-listed per key. */
const SETTING_FIELDS: Record<string, readonly string[]> = {
  'policy.urls': ['privacy', 'terms', 'employer_terms', 'refunds', 'referral_terms'],
  'support.contact': ['email', 'phone', 'hours'],
};

export async function updateSetting(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await adminActionContext();
  if (isRefused(admin)) return admin;
  const key = form.get('key');
  if (typeof key !== 'string' || !SETTING_FIELDS[key]) return outcome('/settings', 'error', 'invalid_request');
  const value: Record<string, string> = {};
  for (const f of SETTING_FIELDS[key]) {
    const v = form.get(f);
    value[f] = typeof v === 'string' ? v.trim().slice(0, 300) : '';
  }
  const reason = String(form.get('reason') ?? '').trim().slice(0, 1000);
  const supabase = await userClient();
  if (!supabase) return outcome('/settings', 'error', 'unavailable');
  const { data, error } = await supabase.rpc('admin_update_setting', { p_key: key, p_value: value, p_reason: reason });
  if (error) return outcome('/settings', 'error', error.code === '42501' ? 'forbidden' : 'unknown');
  const r = data as Result;
  if (!r.ok) {
    return outcome('/settings', 'error', r.fields && !r.fields.reason ? 'setting_invalid' : rpcErrorCode(r));
  }
  return outcome('/settings', 'done', 'settings');
}
