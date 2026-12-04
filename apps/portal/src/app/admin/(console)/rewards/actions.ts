'use server';
import { navigateTo } from '@/lib/action-navigation';
import type { FormState } from '@/lib/forms';
import { adminActionContext, adminCan, isRefused } from '@/server/admin';
import { userClient } from '@/server/supabase';
import { logger } from '@/server/logger';
import { parseRewardsAction, REWARDS_RPC_ERRORS } from '@/lib/rewards-admin';

/**
 * Payout and referral-flag reviews. Runs as the signed-in admin (their aal2 JWT, never the service
 * role): the RPCs re-check rewards.manage, validate the state change and write the audit log.
 * The outcome is shown on /rewards via ?done= / ?error=; the browser navigates there itself
 * (admin-host actions never call redirect(): lib/action-navigation.ts).
 */
export async function reviewRewards(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await adminActionContext();
  if (isRefused(admin)) return admin;
  const back = (key: 'done' | 'error', value: string) =>
    navigateTo(`/rewards?${key}=${encodeURIComponent(value)}`);
  if (!adminCan(admin, 'rewards.manage')) return back('error', 'forbidden');
  const parsed = parseRewardsAction(form);
  if (!parsed.ok) return back('error', parsed.error);
  const supabase = await userClient();
  if (!supabase) return back('error', 'unavailable');
  const { data, error } = await supabase.rpc(parsed.call.fn, parsed.call.args);
  if (error) {
    logger.error('rewards.review_failed', { fn: parsed.call.fn, code: error.code });
    return back('error', 'unknown');
  }
  const result = data as { ok: boolean; error?: string };
  if (!result.ok) {
    const code = (REWARDS_RPC_ERRORS as readonly string[]).includes(result.error ?? '')
      ? (result.error as string)
      : 'unknown';
    return back('error', code);
  }
  return back('done', String(form.get('intent') ?? ''));
}
