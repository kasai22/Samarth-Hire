'use server';
import { redirect } from 'next/navigation';
import { roleHasPermission } from '@samarth/shared';
import { requireAdmin } from '@/server/auth';
import { userClient } from '@/server/supabase';
import { logger } from '@/server/logger';
import { parseRewardsAction, REWARDS_RPC_ERRORS } from '@/lib/rewards-admin';

/**
 * Payout and referral-flag reviews. Runs as the signed-in admin (their aal2 JWT, never the service
 * role): the RPCs re-check rewards.manage, validate the state change and write the audit log.
 */
export async function reviewRewards(form: FormData): Promise<void> {
  const admin = await requireAdmin();
  if (!roleHasPermission(admin.adminRole, 'rewards.manage')) redirect('/rewards?error=forbidden');
  const parsed = parseRewardsAction(form);
  if (!parsed.ok) redirect(`/rewards?error=${parsed.error}`);
  const supabase = await userClient();
  if (!supabase) redirect('/rewards?error=unavailable');
  const { data, error } = await supabase.rpc(parsed.call.fn, parsed.call.args);
  if (error) {
    logger.error('rewards.review_failed', { fn: parsed.call.fn, code: error.code });
    redirect('/rewards?error=unknown');
  }
  const result = data as { ok: boolean; error?: string };
  if (!result.ok) {
    const code = (REWARDS_RPC_ERRORS as readonly string[]).includes(result.error ?? '')
      ? result.error
      : 'unknown';
    redirect(`/rewards?error=${code}`);
  }
  redirect(`/rewards?done=${form.get('intent')}`);
}
