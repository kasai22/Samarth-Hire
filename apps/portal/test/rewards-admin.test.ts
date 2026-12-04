import { describe, expect, it } from 'vitest';
import { parseRewardsAction, rupees } from '@/lib/rewards-admin';

const ID = '7d4f9c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f';
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

describe('admin rewards review forms', () => {
  it('approves a payout with an optional note', () => {
    expect(parseRewardsAction(form({ id: ID, intent: 'approve' }))).toEqual({
      ok: true,
      call: { fn: 'admin_review_payout', args: { p_id: ID, p_approve: true, p_note: null } },
    });
  });

  it('requires a note to reject a payout or review a flag', () => {
    for (const intent of ['reject', 'clear', 'confirm']) {
      expect(parseRewardsAction(form({ id: ID, intent, note: '  ' }))).toEqual({
        ok: false,
        error: 'note_required',
      });
    }
    expect(parseRewardsAction(form({ id: ID, intent: 'confirm', note: 'Same device' }))).toEqual({
      ok: true,
      call: {
        fn: 'admin_review_referral_flag',
        args: { p_id: ID, p_clear: false, p_note: 'Same device' },
      },
    });
  });

  it('requires a payment reference to mark a payout paid', () => {
    expect(parseRewardsAction(form({ id: ID, intent: 'paid' }))).toEqual({
      ok: false,
      error: 'reference_required',
    });
    expect(parseRewardsAction(form({ id: ID, intent: 'paid', reference: ' UTR123 ' }))).toEqual({
      ok: true,
      call: { fn: 'admin_mark_payout_paid', args: { p_id: ID, p_reference: 'UTR123' } },
    });
  });

  it('never takes an amount from the form and rejects unknown intents or ids', () => {
    const parsed = parseRewardsAction(form({ id: ID, intent: 'approve', amount: '5000' }));
    expect(JSON.stringify(parsed)).not.toContain('5000');
    expect(parseRewardsAction(form({ id: 'x', intent: 'approve' }))).toEqual({
      ok: false,
      error: 'invalid_request',
    });
    expect(parseRewardsAction(form({ id: ID, intent: 'refund' }))).toEqual({
      ok: false,
      error: 'invalid_request',
    });
  });

  it('formats whole rupees with Indian grouping', () => {
    expect(rupees(100)).toBe('₹100');
    expect(rupees(150000)).toBe('₹1,50,000');
  });
});
