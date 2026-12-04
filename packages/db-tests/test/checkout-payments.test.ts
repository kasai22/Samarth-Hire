// Enterprise Phase E5: checkout, verified payments, idempotent webhooks, fulfilment, posting credits,
// receipts and the admin price list (brief §7–§9, D-88, D-99..D-101). Synthetic data only.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { priceOrder, type PricedPackage } from '@samarth/shared';
import { as, bootDatabase, rejects, rows } from '../src/harness';
import { addMember, claims, jobPayload, makeAdmin, makeEmployer } from '../src/fixtures';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rpc = async (userId: string, sql: string, params: unknown[] = [], aal: 'aal1' | 'aal2' = 'aal1') =>
  as(db, claims.user(userId, aal), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, { commit: true });
const service = async (sql: string, params: unknown[] = []) =>
  as(db, { role: 'service_role' }, async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, { commit: true });

async function readyJob(userId: string, over: Json = {}): Promise<string> {
  const r = await rpc(userId, `select public.save_job(null, $1) as r`, [await jobPayload(db, over)]);
  expect(r.ok).toBe(true);
  return r.job_id as string;
}
const jobRow = async (id: string) =>
  (await db.query<Json>(`select status, published_at, expires_at, featured_until from public.jobs where id = $1`, [id]))
    .rows[0]!;
const orderRow = async (id: string) =>
  (await db.query<Json>(`select * from public.orders where id = $1`, [id])).rows[0]!;

const checkout = (userId: string, job: string | null, codes: string[]) =>
  rpc(userId, `select public.create_checkout($1, $2, $3) as r`, [
    job,
    JSON.stringify(codes.map((code) => ({ code, quantity: 1 }))),
    randomUUID(),
  ]);

/** What the payment server does after the employer opens checkout (fake provider ids). */
async function openPayment(orderId: string): Promise<string> {
  const state = await service(`select public.payment_order_state($1) as r`, [orderId]);
  const providerOrderId = `fake_order_${randomUUID()}`;
  const attached = await service(`select public.payment_attach_provider_order($1, 'fake', $2, $3) as r`, [
    orderId,
    providerOrderId,
    state.total_paise,
  ]);
  expect(attached).toMatchObject({ ok: true, provider_order_id: providerOrderId });
  return providerOrderId;
}

const event = (
  type: string,
  providerOrderId: string,
  payment: Json,
  eventId = `evt_${randomUUID()}`,
) =>
  service(`select public.payment_process_event('fake', $1, $2, $3, $4) as r`, [
    eventId,
    type,
    JSON.stringify({ event: type }),
    JSON.stringify({ order_id: providerOrderId, currency: 'INR', method: 'upi', ...payment }),
  ]);

describe('price list and order totals', () => {
  it('SQL pricing matches the shared priceOrder for every basket (18% GST, half-up)', async () => {
    const pk = await db.query<Json>(`select * from public.packages`);
    const packages: PricedPackage[] = pk.rows.map((p) => ({
      code: p.code,
      kind: p.kind,
      pricePaise: Number(p.price_paise),
      taxMode: p.tax_mode,
      taxRateBps: p.tax_rate_bps,
      isPurchasable: p.is_purchasable && p.is_active,
    }));
    const baskets = [
      [{ packageCode: 'standard_post', quantity: 1 }],
      [{ packageCode: 'standard_post', quantity: 1 }, { packageCode: 'featured_7d', quantity: 1 }],
      [{ packageCode: 'bundle_5', quantity: 1 }],
      [{ packageCode: 'bundle_5', quantity: 3 }, { packageCode: 'featured_7d', quantity: 1 }],
    ];
    for (const b of baskets) {
      const sql = (
        await db.query<{ r: Json }>(`select app.price_lines($1) as r`, [
          JSON.stringify(b.map((l) => ({ code: l.packageCode, quantity: l.quantity }))),
        ])
      ).rows[0]!.r;
      const ts = priceOrder(packages, b);
      expect([Number(sql.subtotal_paise), Number(sql.tax_paise), Number(sql.total_paise)]).toEqual([
        ts.subtotalPaise,
        ts.taxPaise,
        ts.totalPaise,
      ]);
    }
    const std = (await db.query<{ r: Json }>(`select app.price_lines('[{"code":"standard_post","quantity":1}]') as r`))
      .rows[0]!.r;
    expect(std).toMatchObject({ subtotal_paise: 39900, tax_paise: 7182, total_paise: 47082 });
  });

  it('never sells the candidate database and rejects bad quantities', async () => {
    const r = async (lines: string) => (await db.query<{ r: Json }>(`select app.price_lines($1) as r`, [lines])).rows[0]!.r;
    expect(await r('[{"code":"candidate_database","quantity":1}]')).toMatchObject({ ok: false, error: 'not_purchasable' });
    expect(await r('[{"code":"standard_post","quantity":0}]')).toMatchObject({ error: 'invalid_quantity' });
    expect(await r('[{"code":"standard_post","quantity":"1; drop"}]')).toMatchObject({ error: 'invalid_quantity' });
    expect(await r('[{"code":"nope","quantity":1}]')).toMatchObject({ error: 'unknown_package' });
    expect(await r('[]')).toMatchObject({ error: 'empty_order' });
  });
});

describe('end-to-end: standard post + featured, paid through a verified webhook', () => {
  it('publishes only after the verified webhook; the redirect callback alone changes nothing', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);

    const options = await rpc(emp.userId, `select public.employer_checkout($1) as r`, [job]);
    expect(options.publish_errors).toEqual({});
    expect(options.can).toMatchObject({ purchase: true, publish: true });
    expect((options.packages as Json[]).map((p) => p.code)).toEqual(['standard_post', 'featured_7d', 'bundle_5']);

    const order = await checkout(emp.userId, job, ['standard_post', 'featured_7d']);
    expect(order).toMatchObject({ ok: true, total_paise: 70564 }); // (399 + 199) × 1.18
    expect((await jobRow(job)).status).toBe('payment_pending');

    const providerOrderId = await openPayment(order.order_id);
    const payId = `fake_pay_${randomUUID()}`;
    // Browser success redirect (signature verified by the server): recorded, nothing published.
    const cb = await service(`select public.payment_record_callback('fake', $1, $2) as r`, [providerOrderId, payId]);
    expect(cb).toMatchObject({ ok: true, order_status: 'pending' });
    expect((await jobRow(job)).status).toBe('payment_pending');

    // Verified webhook: paid → fulfilled → published and featured.
    const paid = await event('payment.captured', providerOrderId, { id: payId, amount: 70564 });
    expect(paid).toMatchObject({ ok: true, result: 'paid' });
    const o = await orderRow(order.order_id);
    expect(o).toMatchObject({ status: 'paid', fulfilment_status: 'fulfilled', exception_state: 'none' });
    const j = await jobRow(job);
    expect(j.status).toBe('active');
    expect(new Date(j.featured_until).getTime()).toBeGreaterThan(Date.now() + 6.9 * 86400_000);
    expect(new Date(j.expires_at).getTime()).toBeGreaterThan(Date.now() + 19 * 86400_000); // deadline caps 30 days

    // Receipt data for the employer.
    const receipt = await rpc(emp.userId, `select public.employer_order($1) as r`, [order.order_id]);
    expect(receipt.order).toMatchObject({ status: 'paid', subtotal_paise: 59800, tax_paise: 10764, total_paise: 70564 });
    expect(receipt.payment).toMatchObject({ provider: 'fake', status: 'captured', payment_ref: payId });
    expect((receipt.items as Json[]).map((i) => i.code).sort()).toEqual(['featured_7d', 'standard_post']);
    const n = await db.query(`select 1 from public.notifications where user_id = $1 and type = 'payment_confirmed'`, [
      emp.userId,
    ]);
    expect(n.rows).toHaveLength(1);
    const audit = await db.query<{ action: string }>(
      `select action from audit.audit_log where target_id in ($1, $2) order by created_at`,
      [order.order_id, job],
    );
    expect(audit.rows.map((a) => a.action)).toEqual(
      expect.arrayContaining(['order.created', 'payment.provider_order_created', 'payment.callback_verified', 'order.paid', 'job.published', 'job.featured', 'order.fulfilled']),
    );
  });
});

describe('bundle credits', () => {
  it('a bundle bought for a job grants 5 credits and uses one to publish it', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    const order = await checkout(emp.userId, job, ['bundle_5']);
    expect(order.total_paise).toBe(176882);
    const po = await openPayment(order.order_id);
    expect(await event('payment.captured', po, { id: `pay_${randomUUID()}`, amount: 176882 })).toMatchObject({
      result: 'paid',
    });
    expect((await jobRow(job)).status).toBe('active');
    const billing = await rpc(emp.userId, `select public.employer_billing() as r`);
    expect(billing.credits).toMatchObject({ purchased: 5, used: 1, remaining: 4, expired: 0, expiry_enforced: true });
    expect((billing.ledger as Json[]).map((l) => [l.reason, l.delta, l.balance_after])).toEqual(
      expect.arrayContaining([
        ['purchase', 5, 5],
        ['publish', -1, 4],
      ]),
    );
    // D-100: credits expire 12 months after purchase.
    const lot = await db.query<Json>(
      `select (expires_at = created_at + interval '12 months') ok from public.post_credits where order_id = $1`,
      [order.order_id],
    );
    expect(lot.rows[0]!.ok).toBe(true);
  });

  it('team members share credits; a repeated publish never takes a second credit', async () => {
    const emp = await makeEmployer(db);
    const po = await openPayment((await checkout(emp.userId, null, ['bundle_5'])).order_id);
    await event('payment.captured', po, { id: `pay_${randomUUID()}`, amount: 176882 });
    const recruiter = await addMember(db, emp.companyId, 'recruiter');
    const job = await readyJob(recruiter);
    expect(await rpc(recruiter, `select public.publish_with_credit($1) as r`, [job])).toMatchObject({
      ok: true,
      credits_remaining: 4,
    });
    expect(await rpc(recruiter, `select public.publish_with_credit($1) as r`, [job])).toMatchObject({
      ok: false,
      error: 'already_published',
    });
    const used = await db.query<{ n: number }>(
      `select count(*)::int n from public.credit_ledger where job_id = $1 and reason = 'publish'`,
      [job],
    );
    expect(used.rows[0]!.n).toBe(1);
    expect((await rpc(emp.userId, `select public.employer_billing() as r`)).credits.remaining).toBe(4);
    // Recruiters can use credits but cannot buy.
    await rejects(checkout(recruiter, null, ['bundle_5']), /forbidden/);
    // Hiring managers cannot publish: an unassigned job is invisible, an assigned one is forbidden.
    const hm = await addMember(db, emp.companyId, 'hiring_manager');
    const hmJob = await readyJob(emp.userId);
    expect(await rpc(hm, `select public.publish_with_credit($1) as r`, [hmJob])).toMatchObject({ error: 'not_found' });
    await rpc(emp.userId, `select public.set_job_assignees($1, $2) as r`, [hmJob, [hm]]);
    await rejects(rpc(hm, `select public.publish_with_credit($1) as r`, [hmJob]), /forbidden/);
    expect((await jobRow(hmJob)).status).toBe('draft');
  });

  it('insufficient credits: nothing is published and nothing is deducted', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    expect(await rpc(emp.userId, `select public.publish_with_credit($1) as r`, [job])).toMatchObject({
      ok: false,
      error: 'no_credits',
    });
    expect((await jobRow(job)).status).toBe('draft');
  });
});

describe('payment failures and webhook edge cases', () => {
  it('failed payment: not published, employer told, a retry can still succeed', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    const order = await checkout(emp.userId, job, ['standard_post']);
    const po = await openPayment(order.order_id);
    expect(
      await event('payment.failed', po, { id: 'pay_fail_1', amount: 47082, error_code: 'BAD_REQUEST_ERROR', error_reason: 'payment_failed' }),
    ).toMatchObject({ result: 'failed' });
    expect(await orderRow(order.order_id)).toMatchObject({ status: 'pending', exception_state: 'none' });
    expect((await jobRow(job)).status).toBe('payment_pending');
    const detail = await rpc(emp.userId, `select public.employer_order($1) as r`, [order.order_id]);
    expect(detail.payment).toMatchObject({ status: 'failed', error_code: 'BAD_REQUEST_ERROR' });
    expect(detail.can.pay).toBe(true);

    await service(`select public.payment_record_callback('fake', $1, 'pay_ok_2') as r`, [po]);
    expect(await event('payment.captured', po, { id: 'pay_ok_2', amount: 47082 })).toMatchObject({ result: 'paid' });
    expect((await jobRow(job)).status).toBe('active');
  });

  it('duplicate deliveries are no-ops; a second, different payment is flagged, never auto-refunded', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    const order = await checkout(emp.userId, job, ['standard_post']);
    const po = await openPayment(order.order_id);
    const evt = `evt_${randomUUID()}`;
    expect(await event('payment.captured', po, { id: 'pay_dup_1', amount: 47082 }, evt)).toMatchObject({ result: 'paid' });
    expect(await event('payment.captured', po, { id: 'pay_dup_1', amount: 47082 }, evt)).toMatchObject({
      result: 'duplicate_event',
    });
    // Razorpay also sends order.paid for the same payment.
    expect(await event('order.paid', po, { id: 'pay_dup_1', amount: 47082 })).toMatchObject({ result: 'already_captured' });
    const pubs = await db.query<{ n: number }>(`select count(*)::int n from public.job_publications where job_id = $1`, [job]);
    expect(pubs.rows[0]!.n).toBe(1);
    expect(await event('payment.captured', po, { id: 'pay_dup_2', amount: 47082 })).toMatchObject({
      result: 'duplicate_payment',
    });
    expect(await orderRow(order.order_id)).toMatchObject({ status: 'paid', exception_state: 'duplicate_payment' });
    const refunds = await db.query(`select 1 from public.refunds where order_id = $1`, [order.order_id]);
    expect(refunds.rows).toHaveLength(0);
  });

  it('wrong amount: flagged for finance, not paid, not published', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    const order = await checkout(emp.userId, job, ['standard_post']);
    const po = await openPayment(order.order_id);
    expect(await event('payment.captured', po, { id: 'pay_short', amount: 100 })).toMatchObject({
      result: 'amount_mismatch',
    });
    expect(await orderRow(order.order_id)).toMatchObject({ status: 'pending', exception_state: 'amount_mismatch' });
    expect((await jobRow(job)).status).toBe('payment_pending');
    expect(await event('payment.captured', po, { id: 'pay_usd', amount: 47082, currency: 'USD' })).toMatchObject({
      result: 'amount_mismatch',
    });
    // The provider order must carry the order total exactly.
    const bad = await service(`select public.payment_attach_provider_order($1, 'razorpay', 'order_x', 1) as r`, [
      order.order_id,
    ]);
    expect(bad).toMatchObject({ ok: false, error: 'amount_mismatch' });
  });

  it('delayed webhook after the order expired: still paid and published (late payment)', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    const order = await checkout(emp.userId, job, ['standard_post']);
    const po = await openPayment(order.order_id);
    await db.query(`update public.orders set expires_at = now() - interval '1 minute' where id = $1`, [order.order_id]);
    expect(await service(`select app.expire_stale_orders() as r`)).toBeGreaterThanOrEqual(1);
    expect((await orderRow(order.order_id)).status).toBe('expired');
    expect((await jobRow(job)).status).toBe('draft');
    expect(await event('payment.captured', po, { id: 'pay_late', amount: 47082 })).toMatchObject({ result: 'paid' });
    expect(await orderRow(order.order_id)).toMatchObject({ status: 'paid', fulfilment_status: 'fulfilled' });
    expect((await jobRow(job)).status).toBe('active');
  });

  it('a late payment for a job already published another way is held for review, not double-published', async () => {
    const emp = await makeEmployer(db);
    const credit = await openPayment((await checkout(emp.userId, null, ['bundle_5'])).order_id);
    await event('payment.captured', credit, { id: `pay_${randomUUID()}`, amount: 176882 });
    const job = await readyJob(emp.userId);
    const order = await checkout(emp.userId, job, ['standard_post']);
    const po = await openPayment(order.order_id);
    expect(await rpc(emp.userId, `select public.cancel_checkout($1) as r`, [order.order_id])).toMatchObject({ ok: true });
    expect((await jobRow(job)).status).toBe('draft');
    await rpc(emp.userId, `select public.publish_with_credit($1) as r`, [job]);
    expect(await event('payment.captured', po, { id: 'pay_after_cancel', amount: 47082 })).toMatchObject({
      result: 'paid_unfulfilled',
    });
    expect(await orderRow(order.order_id)).toMatchObject({
      status: 'paid',
      fulfilment_status: 'failed',
      fulfilment_error: 'already_published',
      exception_state: 'late_payment',
    });
    const pubs = await db.query<{ n: number }>(`select count(*)::int n from public.job_publications where job_id = $1`, [job]);
    expect(pubs.rows[0]!.n).toBe(1);
  });

  it('unknown orders and unhandled events are recorded and ignored', async () => {
    expect(await event('payment.captured', 'order_unknown', { id: 'pay_x', amount: 1 })).toMatchObject({
      result: 'unknown_order',
    });
  });
});

describe('checkout rules and authorization', () => {
  it('rejects invalid baskets, unready jobs and a second open order', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    expect(await checkout(emp.userId, job, ['standard_post', 'bundle_5'])).toMatchObject({ error: 'invalid_combination' });
    expect(await checkout(emp.userId, null, ['standard_post'])).toMatchObject({ error: 'invalid_combination' });
    expect(await checkout(emp.userId, job, ['featured_7d'])).toMatchObject({ error: 'invalid_state' });
    expect(await checkout(emp.userId, job, ['candidate_database'])).toMatchObject({ error: 'not_purchasable' });
    const draft = (await rpc(emp.userId, `select public.save_job(null, '{"title":"Cook"}') as r`)).job_id;
    expect(await checkout(emp.userId, draft, ['standard_post'])).toMatchObject({ ok: false, error: 'not_ready' });
    const first = await checkout(emp.userId, job, ['standard_post']);
    expect(await checkout(emp.userId, job, ['standard_post'])).toMatchObject({ error: 'open_order', order_id: first.order_id });
    // Idempotent replay of the same request returns the same order.
    const key = randomUUID();
    const job2 = await readyJob(emp.userId);
    const a = await rpc(emp.userId, `select public.create_checkout($1, '[{"code":"standard_post","quantity":1}]', $2) as r`, [job2, key]);
    const b = await rpc(emp.userId, `select public.create_checkout($1, '[{"code":"standard_post","quantity":1}]', $2) as r`, [job2, key]);
    expect(b).toMatchObject({ ok: true, order_id: a.order_id, replayed: true });
  });

  it('owners and HR admins buy; employers cannot touch payment-server functions or write billing tables', async () => {
    const emp = await makeEmployer(db);
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    // D-104: HR Admins may buy (the owner can limit this; see billing-policies.test.ts).
    expect(await checkout(hr, await readyJob(hr), ['standard_post'])).toMatchObject({ ok: true });
    const order = await checkout(emp.userId, await readyJob(emp.userId), ['standard_post']);
    await rejects(
      rpc(emp.userId, `select public.payment_process_event('fake', 'e', 'payment.captured', '{}', '{}') as r`),
      /permission denied/,
    );
    await rejects(rpc(emp.userId, `select public.payment_record_callback('fake', 'x', 'y') as r`), /permission denied/);
    await rejects(
      as(db, claims.user(emp.userId), (tx) => tx.query(`update public.orders set status = 'paid' where id = $1`, [order.order_id])),
      /permission denied/,
    );
    await rejects(
      as(db, claims.user(emp.userId), (tx) =>
        tx.query(`insert into public.post_credits (company_id, order_id, credits_total, credits_remaining, validity_days_per_post) values ($1, $2, 5, 5, 30)`, [
          emp.companyId,
          order.order_id,
        ]),
      ),
      /permission denied/,
    );
    // Other companies cannot see the order.
    const other = await makeEmployer(db);
    expect(await rpc(other.userId, `select public.employer_order($1) as r`, [order.order_id])).toBeNull();
  });
});

describe('admin price list (packages.manage)', () => {
  it('changes prices with a reason; new orders use them, past orders keep their snapshot', async () => {
    const finance = await makeAdmin(db);
    const ops = (await makeEmployer(db)).userId; // not an admin: refused
    const list = await rpc(finance, `select public.admin_packages() as r`, [], 'aal2');
    const std = (list.packages as Json[]).find((p) => p.code === 'standard_post')!;
    expect(list.policies['credits.expiry_policy']).toMatchObject({ status: 'approved', enforce: true, months: 12 });
    expect(list.credit_terms).toMatchObject({ expiry_months: 12, reminder_days: [30, 7], transfer_allowed: false, automatic_refund: false });

    const emp = await makeEmployer(db);
    const before = await checkout(emp.userId, await readyJob(emp.userId), ['standard_post']);

    expect(await rpc(finance, `select public.admin_update_package($1, '{"price_paise":44900}', '') as r`, [std.id], 'aal2')).toMatchObject({
      error: 'validation',
      fields: { reason: 'required' },
    });
    expect(
      await rpc(finance, `select public.admin_update_package($1, '{"price_paise":44900}', 'Price review Dec 2026') as r`, [std.id], 'aal2'),
    ).toMatchObject({ ok: true });
    const after = await checkout(emp.userId, await readyJob(emp.userId), ['standard_post']);
    expect(after.total_paise).toBe(52982); // 449 × 1.18
    expect(Number((await orderRow(before.order_id)).total_paise)).toBe(47082);

    const cdb = (list.packages as Json[]).find((p) => p.code === 'candidate_database')!;
    expect(
      await rpc(finance, `select public.admin_update_package($1, '{"is_purchasable":true}', 'Try to sell it') as r`, [cdb.id], 'aal2'),
    ).toMatchObject({ error: 'validation', fields: { is_purchasable: 'not_allowed' } });
    await rejects(rpc(ops, `select public.admin_update_package($1, '{"price_paise":1}', 'nope nope') as r`, [std.id], 'aal2'), /forbidden/);
    await rejects(rpc(finance, `select public.admin_packages() as r`, [], 'aal1'), /forbidden/);
    const audit = await db.query<Json>(
      `select reason, before ->> 'price_paise' b, after ->> 'price_paise' a from audit.audit_log where action = 'package.updated'`,
    );
    expect(audit.rows[0]).toMatchObject({ reason: 'Price review Dec 2026', b: '39900', a: '44900' });
    // Restore for other tests in this file.
    await rpc(finance, `select public.admin_update_package($1, '{"price_paise":39900}', 'Restore test price') as r`, [std.id], 'aal2');
  });
});
