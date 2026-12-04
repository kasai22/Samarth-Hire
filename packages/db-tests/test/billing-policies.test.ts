// Enterprise Phase E5.1: approved billing policies. Credit expiry and reminders (D-100), HR Admin
// purchasing with the Owner's billing restriction (D-104), no reactivation of closed or expired jobs
// (D-103), featured add-ons only when the full period can be delivered (D-105) and the database
// guard against the fake payment provider (D-106). Synthetic data only.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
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
const checkout = (userId: string, job: string | null, codes: string[]) =>
  rpc(userId, `select public.create_checkout($1, $2, $3) as r`, [
    job,
    JSON.stringify(codes.map((code) => ({ code, quantity: 1 }))),
    randomUUID(),
  ]);

/** Pays an order through the payment-server RPCs (fake provider, verified webhook). */
async function pay(orderId: string): Promise<Json> {
  const state = await service(`select public.payment_order_state($1) as r`, [orderId]);
  const po = `fake_order_${randomUUID()}`;
  await service(`select public.payment_attach_provider_order($1, 'fake', $2, $3) as r`, [orderId, po, state.total_paise]);
  return service(`select public.payment_process_event('fake', $1, 'payment.captured', '{}', $2) as r`, [
    `evt_${randomUUID()}`,
    JSON.stringify({ id: `pay_${randomUUID()}`, order_id: po, amount: Number(state.total_paise), currency: 'INR', method: 'upi' }),
  ]);
}

async function buyBundle(userId: string): Promise<string> {
  const order = await checkout(userId, null, ['bundle_5']);
  expect(order.ok).toBe(true);
  expect(await pay(order.order_id)).toMatchObject({ result: 'paid' });
  return order.order_id as string;
}

const jobRow = async (id: string) =>
  (await db.query<Json>(`select status, expires_at, featured_until from public.jobs where id = $1`, [id])).rows[0]!;
const notifications = async (userId: string, type: string) =>
  (await db.query<Json>(`select params, link from public.notifications where user_id = $1 and type = $2`, [userId, type])).rows;

describe('credit expiry and conditions (D-100)', () => {
  it('shows the conditions before checkout and dates each lot 12 months from purchase', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    const before = await rpc(emp.userId, `select public.employer_checkout($1) as r`, [job]);
    expect(before.credit_terms).toMatchObject({
      expiry_enforced: true,
      expiry_months: 12,
      reminder_days: [30, 7],
      transfer_allowed: false,
      automatic_refund: false,
    });
    expect(before.credit_terms.lot_expires_at_if_bought_now).toBeTruthy();
    expect(before.credit_lots).toEqual([]);

    const order = await buyBundle(emp.userId);
    const lot = (
      await db.query<Json>(
        `select id, (expires_at = created_at + interval '12 months') twelve from public.post_credits where order_id = $1`,
        [order],
      )
    ).rows[0]!;
    expect(lot.twelve).toBe(true);
    const after = await rpc(emp.userId, `select public.employer_checkout($1) as r`, [job]);
    expect(after.credits_remaining).toBe(5);
    expect(after.credit_lots).toHaveLength(1);
    expect(after.credit_lots[0]).toMatchObject({ remaining: 5, total: 5, expired: false });
    const billing = await rpc(emp.userId, `select public.employer_billing() as r`);
    expect(billing.lots).toHaveLength(1);
    expect(billing.credit_terms.expiry_months).toBe(12);
  });

  it('expired credits stop counting and are written off in the ledger once', async () => {
    const emp = await makeEmployer(db);
    const order = await buyBundle(emp.userId);
    await db.query(`update public.post_credits set expires_at = now() - interval '1 minute' where order_id = $1`, [order]);
    // Unusable at once, even before the scheduled job runs.
    const job = await readyJob(emp.userId);
    expect(await rpc(emp.userId, `select public.publish_with_credit($1) as r`, [job])).toMatchObject({ error: 'no_credits' });
    await service(`select app.run_credit_policies() as r`);
    await service(`select app.run_credit_policies() as r`);
    const ledger = await db.query<Json>(
      `select l.reason, l.delta, l.balance_after from public.credit_ledger l join public.post_credits pc on pc.id = l.post_credit_id
       where pc.order_id = $1 order by l.created_at`,
      [order],
    );
    expect(ledger.rows.map((l) => [l.reason, l.delta, l.balance_after])).toEqual([
      ['purchase', 5, 5],
      ['expiry', -5, 0],
    ]);
    const billing = await rpc(emp.userId, `select public.employer_billing() as r`);
    expect(billing.credits).toMatchObject({ purchased: 5, remaining: 0, expired: 5 });
    expect(billing.lots[0]).toMatchObject({ remaining: 0, expired: true });
  });

  it('reminds billing members 30 and 7 days before expiry, once per reminder', async () => {
    const emp = await makeEmployer(db);
    const hrFull = await addMember(db, emp.companyId, 'hr_admin');
    const hrNone = await addMember(db, emp.companyId, 'hr_admin');
    const recruiter = await addMember(db, emp.companyId, 'recruiter');
    expect(await rpc(emp.userId, `select public.set_company_member_billing_access($1, 'none') as r`, [hrNone])).toMatchObject({ ok: true });
    const order = await buyBundle(emp.userId);
    await service(`select app.run_credit_policies() as r`);
    expect(await notifications(emp.userId, 'credits_expiring')).toHaveLength(0); // 12 months away

    await db.query(`update public.post_credits set expires_at = now() + interval '20 days' where order_id = $1`, [order]);
    await service(`select app.run_credit_policies() as r`);
    await service(`select app.run_credit_policies() as r`);
    const owner = await notifications(emp.userId, 'credits_expiring');
    expect(owner).toHaveLength(1);
    expect(owner[0]).toMatchObject({ link: '/billing', params: { credits: 5, days: 30 } });
    expect(await notifications(hrFull, 'credits_expiring')).toHaveLength(1);
    expect(await notifications(hrNone, 'credits_expiring')).toHaveLength(0);
    expect(await notifications(recruiter, 'credits_expiring')).toHaveLength(0);

    await db.query(`update public.post_credits set expires_at = now() + interval '5 days' where order_id = $1`, [order]);
    await service(`select app.run_credit_policies() as r`);
    const again = await notifications(emp.userId, 'credits_expiring');
    expect(again.map((n) => n.params.days).sort()).toEqual([30, 7]);
  });

  it('admins with packages.manage change the term for new purchases only, with a reason', async () => {
    const finance = await makeAdmin(db, 'finance');
    const support = await makeAdmin(db, 'support');
    const emp = await makeEmployer(db);
    const first = await buyBundle(emp.userId);

    await rejects(rpc(support, `select public.admin_update_credit_policy('{"months":6,"reminder_days":[14]}', 'Policy review') as r`, [], 'aal2'), /forbidden/);
    await rejects(rpc(finance, `select public.admin_update_credit_policy('{"months":6,"reminder_days":[14]}', 'Policy review') as r`, [], 'aal1'), /forbidden/);
    expect(
      await rpc(finance, `select public.admin_update_credit_policy('{"months":0,"reminder_days":[]}', '') as r`, [], 'aal2'),
    ).toMatchObject({ error: 'validation', fields: { reason: 'required', months: 'range', reminder_days: 'range' } });
    expect(
      await rpc(finance, `select public.admin_update_credit_policy('{"months":6,"reminder_days":[7,14,14]}', 'Policy review Dec 2026') as r`, [], 'aal2'),
    ).toMatchObject({ ok: true });
    const terms = (await rpc(emp.userId, `select public.employer_billing() as r`)).credit_terms;
    expect(terms).toMatchObject({ expiry_months: 6, reminder_days: [14, 7] });

    const second = await buyBundle(emp.userId);
    const lots = await db.query<Json>(
      `select order_id, (expires_at = created_at + interval '12 months') twelve, (expires_at = created_at + interval '6 months') six
       from public.post_credits where order_id in ($1, $2)`,
      [first, second],
    );
    const byOrder = Object.fromEntries(lots.rows.map((l) => [l.order_id, l]));
    expect(byOrder[first]).toMatchObject({ twelve: true });
    expect(byOrder[second]).toMatchObject({ six: true });
    const audit = await db.query<Json>(
      `select reason from audit.audit_log where action = 'credits.policy_updated' order by created_at desc limit 1`,
    );
    expect(audit.rows[0]!.reason).toBe('Policy review Dec 2026');

    // Back to the approved policy for the remaining tests.
    await rpc(finance, `select public.admin_update_credit_policy('{"months":12,"reminder_days":[30,7]}', 'Restore approved policy') as r`, [], 'aal2');
  });
});

describe('purchasing permissions (D-104)', () => {
  it('HR Admins buy unless the Owner limits them; enforced in the database', async () => {
    const emp = await makeEmployer(db);
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    const recruiter = await addMember(db, emp.companyId, 'recruiter');
    const hm = await addMember(db, emp.companyId, 'hiring_manager');
    const me = async (u: string) => rpc(u, `select public.employer_me() as r`);

    expect((await me(hr)).permissions).toEqual(expect.arrayContaining(['billing.view', 'billing.purchase']));
    expect(await checkout(hr, null, ['bundle_5'])).toMatchObject({ ok: true });
    await rejects(checkout(recruiter, null, ['bundle_5']), /forbidden/);
    await rejects(checkout(hm, null, ['bundle_5']), /forbidden/);

    // Only the Owner sets billing access, and only for HR Admins.
    await rejects(rpc(hr, `select public.set_company_member_billing_access($1, 'none') as r`, [hr]), /forbidden/);
    expect(await rpc(emp.userId, `select public.set_company_member_billing_access($1, 'view') as r`, [recruiter])).toMatchObject({
      error: 'not_hr_admin',
    });
    expect(await rpc(emp.userId, `select public.set_company_member_billing_access($1, 'all') as r`, [hr])).toMatchObject({
      error: 'validation',
    });

    expect(await rpc(emp.userId, `select public.set_company_member_billing_access($1, 'view') as r`, [hr])).toMatchObject({ ok: true });
    const viewOnly = await me(hr);
    expect(viewOnly.billing_access).toBe('view');
    expect(viewOnly.permissions).toContain('billing.view');
    expect(viewOnly.permissions).not.toContain('billing.purchase');
    await rejects(checkout(hr, null, ['bundle_5']), /forbidden/);
    expect((await rpc(hr, `select public.employer_billing() as r`)).can).toMatchObject({ purchase: false });

    expect(await rpc(emp.userId, `select public.set_company_member_billing_access($1, 'none') as r`, [hr])).toMatchObject({ ok: true });
    expect((await me(hr)).permissions).not.toContain('billing.view');
    await rejects(rpc(hr, `select public.employer_billing() as r`), /forbidden/);
    // Other permissions are untouched.
    expect(await readyJob(hr)).toBeTruthy();

    const audit = await db.query<Json>(
      `select before, after from audit.audit_log where action = 'team.billing_access_changed' and target_id = $1 order by created_at`,
      [hr],
    );
    expect(audit.rows.map((a) => [a.before.billing_access, a.after.billing_access])).toEqual([
      ['full', 'view'],
      ['view', 'none'],
    ]);
    expect(await notifications(hr, 'team_billing_access_changed')).toHaveLength(2);
    const team = await rpc(emp.userId, `select public.company_team() as r`);
    expect((team.members as Json[]).find((m) => m.user_id === hr)).toMatchObject({ billing_access: 'none' });

    // A role change starts from the new role's defaults.
    await rpc(emp.userId, `select public.set_company_member_role($1, 'recruiter') as r`, [hr]);
    await rpc(emp.userId, `select public.set_company_member_role($1, 'hr_admin') as r`, [hr]);
    expect((await me(hr)).permissions).toContain('billing.purchase');
  });

  it('the Owner always keeps full billing, including after an ownership transfer', async () => {
    const emp = await makeEmployer(db);
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    await rpc(emp.userId, `select public.set_company_member_billing_access($1, 'none') as r`, [hr]);
    expect(await rpc(emp.userId, `select public.transfer_company_ownership($1) as r`, [hr])).toMatchObject({ ok: true });
    expect((await rpc(hr, `select public.employer_me() as r`)).permissions).toContain('billing.purchase');
    // The previous owner is now an HR Admin with full billing (role change resets access).
    expect((await rpc(emp.userId, `select public.employer_me() as r`)).permissions).toContain('billing.purchase');
  });
});

describe('re-posting closed or expired jobs (D-103)', () => {
  it('cannot reactivate; Duplicate makes a new draft that pays again and keeps the original', async () => {
    const emp = await makeEmployer(db);
    await buyBundle(emp.userId);
    const job = await readyJob(emp.userId);
    expect(await rpc(emp.userId, `select public.publish_with_credit($1) as r`, [job])).toMatchObject({ ok: true });
    expect(await rpc(emp.userId, `select public.job_action($1, 'close', 'filled') as r`, [job])).toMatchObject({ status: 'closed' });

    expect(await rpc(emp.userId, `select public.publish_with_credit($1) as r`, [job])).toMatchObject({
      error: 'repost_requires_duplicate',
    });
    expect(await checkout(emp.userId, job, ['standard_post'])).toMatchObject({ error: 'repost_requires_duplicate' });
    // The database refuses the transition even for trusted code.
    await rejects(
      db.query(`select app.system_job_status($1, 'active', 'test')`, [job]),
      /illegal job transition closed -> active/,
    );

    const dup = await rpc(emp.userId, `select public.duplicate_job($1) as r`, [job]);
    expect(dup.ok).toBe(true);
    expect((await jobRow(dup.job_id)).status).toBe('draft');
    // The copy passes the publish checks again: the deadline and fee confirmation are re-entered.
    expect(await rpc(emp.userId, `select public.publish_with_credit($1) as r`, [dup.job_id])).toMatchObject({
      error: 'not_ready',
      fields: { application_deadline: 'required', no_candidate_fees_confirmed: 'confirm' },
    });
    expect(await rpc(emp.userId, `select public.save_job($1, $2) as r`, [dup.job_id, await jobPayload(db)])).toMatchObject({ ok: true });
    expect(await rpc(emp.userId, `select public.publish_with_credit($1) as r`, [dup.job_id])).toMatchObject({
      ok: true,
      credits_remaining: 3,
    });
    expect((await jobRow(job)).status).toBe('closed');
    const pubs = await db.query<Json>(`select job_id from public.job_publications where job_id in ($1, $2)`, [job, dup.job_id]);
    expect(pubs.rows).toHaveLength(2);
  });

  it('an expired job is not republished by a paid order either', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    const order = await checkout(emp.userId, job, ['standard_post']);
    expect(await pay(order.order_id)).toMatchObject({ result: 'paid' });
    await db.query(`update public.jobs set expires_at = now() - interval '1 minute' where id = $1`, [job]);
    await db.query(`select app.system_job_status($1, 'expired', 'validity_ended')`, [job]);
    expect(await checkout(emp.userId, job, ['standard_post'])).toMatchObject({ error: 'repost_requires_duplicate' });
  });
});

describe('featured add-on needs the full period (D-105)', () => {
  it('is not sold when fewer than 7 full days remain, or on a paused listing', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    expect(await pay((await checkout(emp.userId, job, ['standard_post'])).order_id)).toMatchObject({ result: 'paid' });
    await db.query(`update public.jobs set expires_at = now() + interval '6 days 23 hours' where id = $1`, [job]);
    expect(await checkout(emp.userId, job, ['featured_7d'])).toMatchObject({ error: 'featured_too_short' });
    await db.query(`update public.jobs set expires_at = now() + interval '8 days' where id = $1`, [job]);
    await rpc(emp.userId, `select public.job_action($1, 'pause') as r`, [job]);
    expect(await checkout(emp.userId, job, ['featured_7d'])).toMatchObject({ error: 'invalid_state' });
    await rpc(emp.userId, `select public.job_action($1, 'resume') as r`, [job]);
    expect(await checkout(emp.userId, job, ['featured_7d'])).toMatchObject({ ok: true });

    // Publishing with featured: the new listing must run 7 days (deadline in 3 days → refused).
    const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const short = await readyJob(emp.userId, { application_deadline: soon });
    expect(await checkout(emp.userId, short, ['standard_post', 'featured_7d'])).toMatchObject({ error: 'featured_too_short' });
    expect(await checkout(emp.userId, short, ['standard_post'])).toMatchObject({ ok: true });
  });

  it('a period that can no longer be delivered is flagged for review, never shortened', async () => {
    const emp = await makeEmployer(db);
    const job = await readyJob(emp.userId);
    expect(await pay((await checkout(emp.userId, job, ['standard_post'])).order_id)).toMatchObject({ result: 'paid' });
    const order = await checkout(emp.userId, job, ['featured_7d']);
    expect(order.ok).toBe(true);
    // The listing shortens before the payment arrives.
    await db.query(`update public.jobs set expires_at = now() + interval '3 days' where id = $1`, [job]);
    expect(await pay(order.order_id)).toMatchObject({ result: 'paid_unfulfilled' });
    expect((await jobRow(job)).featured_until).toBeNull();
    const o = (await db.query<Json>(`select fulfilment_error, exception_state from public.orders where id = $1`, [order.order_id])).rows[0]!;
    expect(o).toMatchObject({ fulfilment_error: 'featured_not_applied', exception_state: 'paid_unfulfilled' });
  });
});

describe('fake payment provider guard (D-106)', () => {
  it('the database refuses fake payments unless the development setting allows them', async () => {
    const emp = await makeEmployer(db);
    const order = await checkout(emp.userId, await readyJob(emp.userId), ['standard_post']);
    const state = await service(`select public.payment_order_state($1) as r`, [order.order_id]);
    // Migrations default to off; only seed.sql turns it on.
    const def = await db.query<Json>(`select value from public.app_settings where key = 'payments.fake_allowed'`);
    expect(def.rows[0]!.value).toBe(true);
    await db.query(`update public.app_settings set value = 'false' where key = 'payments.fake_allowed'`);
    try {
      await rejects(
        service(`select public.payment_attach_provider_order($1, 'fake', 'fake_order_x', $2) as r`, [order.order_id, state.total_paise]),
        /fake payment provider is disabled/,
      );
      await rejects(
        service(`select public.payment_process_event('fake', 'evt_guard', 'payment.captured', '{}', '{}') as r`),
        /fake payment provider is disabled/,
      );
      // The real (test-mode) provider is unaffected.
      expect(
        await service(`select public.payment_attach_provider_order($1, 'razorpay', 'order_T9', $2) as r`, [order.order_id, state.total_paise]),
      ).toMatchObject({ ok: true });
    } finally {
      await db.query(`update public.app_settings set value = 'true' where key = 'payments.fake_allowed'`);
    }
  });

  it('no client role can change the switch', async () => {
    const admin = await makeAdmin(db, 'super_admin');
    await rejects(
      as(db, claims.user(admin, 'aal2'), (tx) =>
        tx.query(`update public.app_settings set value = 'true' where key = 'payments.fake_allowed'`),
      ),
      /permission denied/,
    );
  });
});
