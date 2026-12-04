// Employee S7: Samarth Rewards (brief §9, D-67, D-74): eligibility on profile completion, ₹20 per
// eligible referral, ₹100 blocks after the hold, fraud holds, payouts with admin approval, and the
// append-only ledger. All accounts are synthetic.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rows } from '../src/harness';
import {
  claims,
  fillRequiredProfile,
  makeAdmin,
  makeCandidate,
  makeCompleteCandidate,
} from '../src/fixtures';

type Rewards = {
  code: string;
  counts: {
    shared: number;
    joined: number;
    completed: number;
    eligible: number;
    in_review: number;
  };
  progress: { in_block: number; remaining: number; next_unlock_at: string | null };
  balances: { earned: number; pending: number; available: number; in_review: number; paid: number };
  history: { type: string; amount: number }[];
  payouts: { id: string; amount: number; status: string; upi: string }[];
  open_payout: boolean;
};
type Result = { ok: boolean; error?: string; id?: string; amount?: number };

let db: PGlite;
let finance: string;

const call = <T>(who: string, sql: string, params: unknown[] = [], aal: 'aal1' | 'aal2' = 'aal1') =>
  as(db, claims.user(who, aal), async (tx) => (await rows<{ r: T }>(tx, sql, params))[0]!.r, {
    commit: true,
  });
const rewards = (who: string) => call<Rewards>(who, `select public.my_rewards() r`);
const setting = (key: string, value: string) =>
  db.query(`update public.app_settings set value = $2::jsonb where key = $1`, [key, value]);

async function makeReferrer(): Promise<{ id: string; code: string }> {
  const id = await makeCompleteCandidate(db);
  const r = await db.query<{ code: string }>(`select app.ensure_referral_code($1) code`, [id]);
  return { id, code: r.rows[0]!.code };
}

/** A new candidate who signs up with the code; `complete` finishes their mandatory profile. */
async function refer(code: string, opts: { complete?: boolean; pincode?: string } = {}) {
  const id = await makeCandidate(db);
  const r = await call<Result>(id, `select public.apply_referral_code($1) r`, [code]);
  expect(r.ok).toBe(true);
  if (opts.complete !== false) {
    await fillRequiredProfile(db, id);
    if (opts.pincode) {
      await db.query(`update public.candidate_profiles set pincode = $2 where user_id = $1`, [
        id,
        opts.pincode,
      ]);
    }
    await db.query(`update public.candidate_profiles set completed_at = now() where user_id = $1`, [
      id,
    ]);
  }
  return id;
}

beforeAll(async () => {
  db = await bootDatabase();
  finance = await makeAdmin(db);
});
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await setting('rewards.hold_days', '7');
  await setting('rewards.burst_limit', '50');
  await setting('rewards.cluster_limit', '50');
  await setting('rewards.monthly_cap', '50');
});

describe('eligibility and crediting', () => {
  it('signing up with a code earns nothing; completing the mandatory profile earns ₹20 pending', async () => {
    const ref = await makeReferrer();
    const friend = await refer(ref.code, { complete: false });
    let r = await rewards(ref.id);
    expect(r.counts).toMatchObject({ joined: 1, completed: 0, eligible: 0 });
    expect(r.balances.earned).toBe(0);

    await fillRequiredProfile(db, friend);
    await db.query(`update public.candidate_profiles set completed_at = now() where user_id = $1`, [
      friend,
    ]);
    r = await rewards(ref.id);
    expect(r.counts).toMatchObject({ joined: 1, completed: 1, eligible: 1 });
    expect(r.balances).toMatchObject({ earned: 20, pending: 20, available: 0 });
    expect(r.progress).toEqual({ in_block: 1, remaining: 4, next_unlock_at: null });

    // Re-evaluating never credits twice.
    await db.query(`select app.evaluate_referral($1)`, [friend]);
    await db.query(
      `update public.referral_attributions set status = 'pending' where referee_id = $1`,
      [friend],
    );
    await db.query(`select app.evaluate_referral($1)`, [friend]);
    const credits = await db.query(
      `select count(*)::int n from public.reward_ledger where referee_id = $1 and entry_type = 'referral_earned'`,
      [friend],
    );
    expect(credits.rows).toEqual([{ n: 1 }]);
  });

  it('five eligible referrals make ₹100 that unlocks only after the hold period', async () => {
    const ref = await makeReferrer();
    for (let i = 0; i < 5; i++) await refer(ref.code);
    let r = await rewards(ref.id);
    expect(r.balances).toMatchObject({ earned: 100, pending: 100, available: 0 });
    expect(r.progress.in_block).toBe(0);
    expect(r.progress.remaining).toBe(5);
    expect(r.progress.next_unlock_at).not.toBeNull();

    await setting('rewards.hold_days', '0');
    r = await rewards(ref.id);
    expect(r.balances).toMatchObject({ earned: 100, pending: 0, available: 100 });
    expect(r.progress.next_unlock_at).toBeNull();
    expect(r.history.map((h) => h.type)).toContain('block_unlocked');
  });

  it('a burst of referrals is held for review instead of credited, and clearing it credits', async () => {
    await setting('rewards.burst_limit', '2');
    const ref = await makeReferrer();
    await refer(ref.code);
    await refer(ref.code);
    const third = await refer(ref.code);
    const r = await rewards(ref.id);
    expect(r.counts).toMatchObject({ eligible: 2, in_review: 1 });
    expect(r.balances.earned).toBe(40);

    const flags = await call<{ id: string; kind: string; referee_id: string }[]>(
      finance,
      `select public.admin_referral_flags('open') r`,
      [],
      'aal2',
    );
    const flag = flags.find((f) => f.referee_id === third)!;
    expect(flag.kind).toBe('burst');
    expect(
      await call<Result>(
        finance,
        `select public.admin_review_referral_flag($1, true, '') r`,
        [flag.id],
        'aal2',
      ),
    ).toEqual({ ok: false, error: 'note_required' });
    expect(
      await call<Result>(
        finance,
        `select public.admin_review_referral_flag($1, true, 'Checked: real friends') r`,
        [flag.id],
        'aal2',
      ),
    ).toEqual({ ok: true });
    expect((await rewards(ref.id)).balances.earned).toBe(60);
  });

  it('a PIN-code cluster and the monthly cap also hold referrals; confirming rejects them', async () => {
    await setting('rewards.cluster_limit', '1');
    const a = await makeReferrer();
    await refer(a.code, { pincode: '530026' });
    const clustered = await refer(a.code, { pincode: '530026' });
    await refer(a.code, { pincode: '530017' });
    expect((await rewards(a.id)).counts).toMatchObject({ eligible: 2, in_review: 1 });
    const flag = (
      await call<{ id: string; kind: string; referee_id: string }[]>(
        finance,
        `select public.admin_referral_flags('open') r`,
        [],
        'aal2',
      )
    ).find((f) => f.referee_id === clustered)!;
    expect(flag.kind).toBe('cluster');
    await call(
      finance,
      `select public.admin_review_referral_flag($1, false, 'Same household') r`,
      [flag.id],
      'aal2',
    );
    const status = await db.query(
      `select status from public.referral_attributions where referee_id = $1`,
      [clustered],
    );
    expect(status.rows).toEqual([{ status: 'rejected' }]);
    expect((await rewards(a.id)).balances.earned).toBe(40);

    await setting('rewards.monthly_cap', '1');
    const b = await makeReferrer();
    await refer(b.code);
    await refer(b.code);
    expect((await rewards(b.id)).counts).toMatchObject({ eligible: 1, in_review: 1 });
  });
});

describe('payouts', () => {
  it('requests the available balance to a UPI ID; finance approves and marks it paid', async () => {
    await setting('rewards.hold_days', '0');
    const ref = await makeReferrer();
    expect(await call<Result>(ref.id, `select public.request_payout('asha@okaxis') r`)).toEqual({
      ok: false,
      error: 'nothing_to_withdraw',
    });
    for (let i = 0; i < 5; i++) await refer(ref.code);
    expect(await call<Result>(ref.id, `select public.request_payout('not a upi') r`)).toEqual({
      ok: false,
      error: 'invalid_upi',
    });
    const req = await call<Result>(ref.id, `select public.request_payout(' Asha.K@OkAxis ') r`);
    expect(req).toMatchObject({ ok: true, amount: 100 });
    expect(await call<Result>(ref.id, `select public.request_payout('asha@okaxis') r`)).toEqual({
      ok: false,
      error: 'payout_pending',
    });

    let r = await rewards(ref.id);
    expect(r.balances).toMatchObject({ available: 0, in_review: 100, paid: 0 });
    expect(r.payouts[0]).toMatchObject({ amount: 100, status: 'requested', upi: 'as***@okaxis' });
    expect(r.open_payout).toBe(true);

    // Not paid until approved, and never without a reference.
    expect(
      await call<Result>(
        finance,
        `select public.admin_mark_payout_paid($1, 'UTR123') r`,
        [req.id],
        'aal2',
      ),
    ).toEqual({ ok: false, error: 'invalid_state' });
    const queue = await call<{ id: string; upi_id: string; full_name: string }[]>(
      finance,
      `select public.admin_payout_requests('requested') r`,
      [],
      'aal2',
    );
    expect(queue.find((q) => q.id === req.id)).toMatchObject({ upi_id: 'asha.k@okaxis' });
    expect(
      await call<Result>(
        finance,
        `select public.admin_review_payout($1, true) r`,
        [req.id],
        'aal2',
      ),
    ).toEqual({ ok: true });
    expect(
      await call<Result>(
        finance,
        `select public.admin_mark_payout_paid($1, ' ') r`,
        [req.id],
        'aal2',
      ),
    ).toEqual({ ok: false, error: 'reference_required' });
    expect(
      await call<Result>(
        finance,
        `select public.admin_mark_payout_paid($1, 'UTR123') r`,
        [req.id],
        'aal2',
      ),
    ).toEqual({ ok: true });

    r = await rewards(ref.id);
    expect(r.balances).toMatchObject({ available: 0, in_review: 0, paid: 100 });
    expect(r.payouts[0]!.status).toBe('paid');
    const audit = await db.query<{ after: Record<string, unknown> }>(
      `select after from audit.audit_log where action = 'payout.requested' and target_id = $1`,
      [req.id],
    );
    expect(JSON.stringify(audit.rows)).not.toContain('okaxis');
  });

  it('a rejected payout returns the amount to the available balance', async () => {
    await setting('rewards.hold_days', '0');
    const ref = await makeReferrer();
    for (let i = 0; i < 5; i++) await refer(ref.code);
    const req = await call<Result>(ref.id, `select public.request_payout('ravi@ybl') r`);
    expect(
      await call<Result>(
        finance,
        `select public.admin_review_payout($1, false) r`,
        [req.id],
        'aal2',
      ),
    ).toEqual({ ok: false, error: 'note_required' });
    await call(
      finance,
      `select public.admin_review_payout($1, false, 'UPI name mismatch') r`,
      [req.id],
      'aal2',
    );
    const r = await rewards(ref.id);
    expect(r.balances).toMatchObject({ available: 100, in_review: 0, paid: 0 });
    expect(r.open_payout).toBe(false);
  });
});

describe('access', () => {
  it('only the Admin with MFA reaches the queue; candidates and deactivated admins cannot', async () => {
    const ref = await makeReferrer();
    const ops = await makeAdmin(db);
    await db.query(`update public.admin_users set is_active = false where user_id = $1`, [ops]);
    for (const [who, aal] of [
      [ref.id, 'aal1'],
      [ops, 'aal2'],
      [finance, 'aal1'],
    ] as const) {
      await as(db, claims.user(who, aal), (tx) =>
        fails(tx, `select public.admin_payout_requests()`, [], /forbidden/),
      );
    }
  });

  it('clients cannot read or write the rewards tables; the ledger is append-only', async () => {
    const ref = await makeReferrer();
    await as(db, claims.user(ref.id), async (tx) => {
      for (const table of ['reward_ledger', 'payout_requests', 'referral_flags']) {
        await fails(tx, `select * from public.${table}`, [], /permission denied/);
      }
      await fails(
        tx,
        `insert into public.reward_ledger (user_id, entry_type, amount, referee_id) values ($1, 'referral_earned', 999, $1)`,
        [ref.id],
        /permission denied/,
      );
    });
    await refer(ref.code);
    await expect(db.query(`update public.reward_ledger set amount = 999`)).rejects.toThrow();
    await expect(db.query(`delete from public.reward_ledger`)).rejects.toThrow();
  });

  it('counts shares of the code and incomplete candidates have no rewards', async () => {
    const ref = await makeReferrer();
    await call(ref.id, `select public.record_referral_share() r`);
    await call(ref.id, `select public.record_referral_share() r`);
    expect((await rewards(ref.id)).counts.shared).toBe(2);
    const incomplete = await makeCandidate(db);
    await as(db, claims.user(incomplete), (tx) =>
      fails(tx, `select public.my_rewards()`, [], /profile_incomplete/),
    );
  });
});
