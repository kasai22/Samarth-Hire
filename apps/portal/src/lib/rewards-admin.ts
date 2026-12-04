// Admin Samarth Rewards (D-67, D-74): pure parsing of the review forms into RPC calls, kept free of
// Next.js so it can be unit-tested. Amounts are never taken from the form: the database decides them.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 500;

export type RewardsRpcCall =
  | { fn: 'admin_review_payout'; args: { p_id: string; p_approve: boolean; p_note: string | null } }
  | { fn: 'admin_mark_payout_paid'; args: { p_id: string; p_reference: string } }
  | { fn: 'admin_review_referral_flag'; args: { p_id: string; p_clear: boolean; p_note: string } };

export type RewardsActionError = 'invalid_request' | 'note_required' | 'reference_required';

/** Errors the RPCs return that the page explains; anything else is shown as a generic failure. */
export const REWARDS_RPC_ERRORS = [
  'not_found',
  'invalid_state',
  'note_required',
  'reference_required',
  'forbidden',
] as const;

function text(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '';
}

export function parseRewardsAction(
  form: FormData,
): { ok: true; call: RewardsRpcCall } | { ok: false; error: RewardsActionError } {
  const id = text(form, 'id');
  if (!UUID.test(id)) return { ok: false, error: 'invalid_request' };
  const note = text(form, 'note');
  switch (text(form, 'intent')) {
    case 'approve':
      return {
        ok: true,
        call: {
          fn: 'admin_review_payout',
          args: { p_id: id, p_approve: true, p_note: note || null },
        },
      };
    case 'reject':
      if (!note) return { ok: false, error: 'note_required' };
      return {
        ok: true,
        call: { fn: 'admin_review_payout', args: { p_id: id, p_approve: false, p_note: note } },
      };
    case 'paid': {
      const reference = text(form, 'reference');
      if (!reference || reference.length > 100) return { ok: false, error: 'reference_required' };
      return {
        ok: true,
        call: { fn: 'admin_mark_payout_paid', args: { p_id: id, p_reference: reference } },
      };
    }
    case 'clear':
    case 'confirm':
      if (!note) return { ok: false, error: 'note_required' };
      return {
        ok: true,
        call: {
          fn: 'admin_review_referral_flag',
          args: { p_id: id, p_clear: text(form, 'intent') === 'clear', p_note: note },
        },
      };
    default:
      return { ok: false, error: 'invalid_request' };
  }
}

/** Whole rupees, Indian grouping: 1500 → "₹1,500". */
export function rupees(amount: number): string {
  return `₹${new Intl.NumberFormat('en-IN').format(amount)}`;
}

export interface AdminPayout {
  id: string;
  user_id: string;
  full_name: string | null;
  amount: number;
  upi_id: string;
  status: 'requested' | 'approved' | 'rejected' | 'paid';
  requested_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  paid_reference: string | null;
  paid_at: string | null;
  eligible_referrals: number;
  open_flags: number;
}

export interface AdminReferralFlag {
  id: string;
  kind: 'burst' | 'cluster' | 'monthly_cap';
  details: Record<string, unknown>;
  status: 'open' | 'cleared' | 'confirmed';
  created_at: string;
  review_note: string | null;
  referrer_id: string;
  referrer_name: string | null;
  referee_id: string;
  referee_name: string | null;
  referee_pincode: string | null;
  referrer_eligible: number;
}
