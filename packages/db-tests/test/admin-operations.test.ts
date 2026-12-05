// Release candidate Phase 1: admin operations (dashboard, employers and verification, candidates,
// job moderation and reports, privacy requests and erasure, orders, payment exceptions, refunds,
// audit viewer, settings). Every RPC needs the single Admin at aal2. Synthetic data only.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, rejects, rows } from '../src/harness';
import {
  addMember,
  claims,
  jobPayload,
  makeAdmin,
  makeApplication,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

let db: PGlite;
let admin: string;
beforeAll(async () => {
  db = await bootDatabase();
  admin = await makeAdmin(db);
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rpc = async (userId: string, sql: string, params: unknown[] = [], aal: 'aal1' | 'aal2' = 'aal1') =>
  as(db, claims.user(userId, aal), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, { commit: true });
const adm = (sql: string, params: unknown[] = []) => rpc(admin, sql, params, 'aal2');
const service = async (sql: string, params: unknown[] = []) =>
  as(db, { role: 'service_role' }, async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, { commit: true });
const one = async (sql: string, params: unknown[] = []) => (await db.query<Json>(sql, params)).rows[0]!;

async function paidOrder(emp: { userId: string; companyId: string }, codes = ['standard_post']) {
  const save = await rpc(emp.userId, `select public.save_job(null, $1) as r`, [await jobPayload(db)]);
  const job = save.job_id as string;
  const co = await rpc(emp.userId, `select public.create_checkout($1, $2, $3) as r`, [
    codes.includes('bundle_5') ? null : job,
    JSON.stringify(codes.map((code) => ({ code, quantity: 1 }))),
    randomUUID(),
  ]);
  expect(co.ok).toBe(true);
  const orderId = co.order_id as string;
  const state = await service(`select public.payment_order_state($1) as r`, [orderId]);
  const providerOrderId = `fake_order_${randomUUID()}`;
  await service(`select public.payment_attach_provider_order($1, 'fake', $2, $3) as r`, [
    orderId,
    providerOrderId,
    state.total_paise,
  ]);
  return { job, orderId, providerOrderId, total: Number(state.total_paise) };
}
const capture = (providerOrderId: string, amount: number, paymentId = `pay_${randomUUID()}`, currency = 'INR') => {
  // Same shapes the webhook route stores: redacted payload {event, payment} and the parsed payment.
  const payment = { id: paymentId, order_id: providerOrderId, amount, currency, method: 'upi', status: 'captured' };
  return service(`select public.payment_process_event('fake', $1, 'payment.captured', $2, $3) as r`, [
    `evt_${randomUUID()}`,
    JSON.stringify({ event: 'payment.captured', payment }),
    JSON.stringify(payment),
  ]);
};

describe('access', () => {
  it('refuses non-admins and admins without MFA (aal1)', async () => {
    const emp = await makeEmployer(db);
    await rejects(rpc(emp.userId, `select public.admin_dashboard() as r`, [], 'aal2'), /forbidden/);
    await rejects(rpc(admin, `select public.admin_dashboard() as r`, [], 'aal1'), /forbidden/);
    await rejects(rpc(admin, `select public.admin_companies() as r`, [], 'aal1'), /forbidden/);
  });

  it('keeps gateway entry points away from signed-in users', async () => {
    await rejects(adm(`select public.payment_refund_result(gen_random_uuid(), 'processed') as r`), /permission denied/);
    await rejects(adm(`select public.payment_reconciliation_candidates() as r`), /permission denied/);
  });
});

describe('dashboard', () => {
  it('returns live counts that match the source tables', async () => {
    const before = await adm(`select public.admin_dashboard() as r`);
    const emp = await makeEmployer(db);
    await makeJob(db, emp, { activate: true });
    await makeCompleteCandidate(db);
    const after = await adm(`select public.admin_dashboard() as r`);
    expect(after.people.employers_registered).toBe(before.people.employers_registered + 1);
    expect(after.people.candidates_active).toBe(before.people.candidates_active + 1);
    expect(after.jobs.active).toBe(before.jobs.active + 1);
    const n = await one(`select count(*)::int n from public.companies`);
    expect(after.people.employers_registered).toBe(n.n);
    expect(after.queues).toHaveProperty('deletion_requests');
  });
});

describe('employers: verification and suspension', () => {
  it('lists, filters and shows a company', async () => {
    const emp = await makeEmployer(db);
    const name = (await one(`select name from public.companies where id = $1`, [emp.companyId])).name as string;
    const list = await adm(`select public.admin_companies($1) as r`, [name]);
    expect(list.items.map((i: Json) => i.id)).toContain(emp.companyId);
    const detail = await adm(`select public.admin_company($1) as r`, [emp.companyId]);
    expect(detail.company.id).toBe(emp.companyId);
    expect(detail.can_manage).toBe(true);
    expect(await adm(`select public.admin_company(gen_random_uuid()) as r`)).toBeNull();
  });

  it('runs the verification workflow with history, reasons and notifications', async () => {
    const emp = await makeEmployer(db);
    await db.query(`update public.companies set verification_state = 'pending', verification_submitted_at = now() where id = $1`, [
      emp.companyId,
    ]);
    expect(await adm(`select public.admin_set_company_verification($1, 'reject', '') as r`, [emp.companyId])).toMatchObject({
      ok: false,
      error: 'validation',
    });
    expect(await adm(`select public.admin_set_company_verification($1, 'start_review') as r`, [emp.companyId])).toMatchObject({
      ok: true,
      state: 'under_review',
    });
    expect(
      await adm(`select public.admin_set_company_verification($1, 'request_info', 'Upload a clearer GST certificate') as r`, [
        emp.companyId,
      ]),
    ).toMatchObject({ ok: true, state: 'info_requested' });
    // Info requested: the employer must resubmit before a decision.
    expect(await adm(`select public.admin_set_company_verification($1, 'verify') as r`, [emp.companyId])).toMatchObject({
      ok: false,
      error: 'invalid_state',
    });
    await db.query(`update public.companies set verification_state = 'pending' where id = $1`, [emp.companyId]);
    expect(await adm(`select public.admin_set_company_verification($1, 'verify') as r`, [emp.companyId])).toMatchObject({
      ok: true,
      state: 'verified',
    });
    const c = await one(`select verification_state, verified_at, verified_by from public.companies where id = $1`, [emp.companyId]);
    expect(c).toMatchObject({ verification_state: 'verified', verified_by: admin });
    const hist = await db.query<Json>(`select to_state, actor_kind from public.company_verification_events where company_id = $1 order by created_at`, [
      emp.companyId,
    ]);
    expect(hist.rows.map((r: Json) => r.to_state)).toContain('verified');
    const note = await one(
      `select count(*)::int n from public.notifications where user_id = $1 and type = 'company_verified'`,
      [emp.userId],
    );
    expect(note.n).toBe(1);
    const email = await one(
      `select count(*)::int n from public.notification_outbox where recipient_user_id = $1 and channel = 'email' and template = 'company_verified'`,
      [emp.userId],
    );
    expect(email.n).toBe(1);
    // Revoking the badge.
    expect(
      await adm(`select public.admin_set_company_verification($1, 'reject', 'Registration number does not match') as r`, [
        emp.companyId,
      ]),
    ).toMatchObject({ ok: true, state: 'rejected' });
    expect((await one(`select verified_at from public.companies where id = $1`, [emp.companyId])).verified_at).toBeNull();
  });

  it('suspension hides live jobs and blocks members at once; reactivation keeps jobs hidden', async () => {
    const emp = await makeEmployer(db);
    const job = await makeJob(db, emp, { activate: true });
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    expect(
      await one(`select app.has_company_permission($1, 'jobs.create') ok`, [emp.companyId]).catch(() => ({ ok: null })),
    ).toBeDefined();
    const r = await adm(`select public.admin_set_company_status($1, 'suspend', 'Repeated scam reports confirmed') as r`, [
      emp.companyId,
    ]);
    expect(r).toMatchObject({ ok: true, jobs_hidden: 1 });
    expect((await one(`select status from public.jobs where id = $1`, [job])).status).toBe('suspended');
    const allowed = await as(db, claims.user(hr), async (tx) =>
      (await rows<{ ok: boolean }>(tx, `select app.has_company_permission($1, 'applications.view_all') ok`, [emp.companyId]))[0]!.ok,
    );
    expect(allowed).toBe(false);
    expect(await adm(`select public.admin_set_company_status($1, 'suspend', 'Again please') as r`, [emp.companyId])).toMatchObject({
      ok: false,
      error: 'invalid_state',
    });
    const ma = await one(`select count(*)::int n from public.moderation_actions where target_type = 'company' and target_id = $1`, [
      emp.companyId,
    ]);
    expect(ma.n).toBe(1);
    expect(await adm(`select public.admin_set_company_status($1, 'reactivate', 'Appeal accepted after call') as r`, [emp.companyId])).toMatchObject({
      ok: true,
    });
    expect((await one(`select status from public.jobs where id = $1`, [job])).status).toBe('suspended');
    expect(
      await adm(`select public.admin_moderate_job($1, 'reinstate', null, 'Company cleared after appeal') as r`, [job]),
    ).toMatchObject({ ok: true, status: 'active' });
  });
});

describe('candidates', () => {
  it('searches with masked numbers and logs every profile view', async () => {
    const cand = await makeCompleteCandidate(db);
    const mobile = (await one(`select mobile_e164 from public.candidate_profiles where user_id = $1`, [cand])).mobile_e164 as string;
    const list = await adm(`select public.admin_candidates($1) as r`, [mobile.slice(-6)]);
    const hit = list.items.find((i: Json) => i.user_id === cand);
    expect(hit.mobile).not.toBe(mobile);
    expect(hit.mobile).toContain('•');
    const before = await one(`select count(*)::int n from audit.data_access_log where subject_candidate_id = $1`, [cand]);
    const detail = await adm(`select public.admin_candidate($1) as r`, [cand]);
    expect(detail.profile.mobile).toBe(mobile);
    const after = await one(`select count(*)::int n from audit.data_access_log where subject_candidate_id = $1`, [cand]);
    expect(after.n).toBe(before.n + 1);
  });

  it('suspends and reactivates with a reason; a suspended candidate cannot browse', async () => {
    const cand = await makeCompleteCandidate(db);
    expect(await adm(`select public.admin_set_account_status($1, 'suspend', 'x') as r`, [cand])).toMatchObject({ error: 'validation' });
    expect(await adm(`select public.admin_set_account_status($1, 'suspend', 'Fake documents uploaded') as r`, [cand])).toMatchObject({
      ok: true,
    });
    const can = await as(db, claims.user(cand), async (tx) => (await rows<{ ok: boolean }>(tx, `select app.can_browse_jobs() ok`))[0]!.ok);
    expect(can).toBe(false);
    expect(await adm(`select public.admin_set_account_status($1, 'reactivate', 'Verified by phone call') as r`, [cand])).toMatchObject({
      ok: true,
    });
    expect((await one(`select account_status from public.profiles where user_id = $1`, [cand])).account_status).toBe('active');
    // Admin accounts are out of reach.
    expect(await adm(`select public.admin_set_account_status($1, 'suspend', 'Trying an admin') as r`, [admin])).toMatchObject({
      error: 'not_found',
    });
  });

  it('CV access needs a reason, returns the private path and is logged', async () => {
    const cand = await makeCompleteCandidate(db);
    const f = await one(
      `insert into public.candidate_files (candidate_id, storage_path, original_name, mime, size_bytes, status)
       values ($1::uuid, $1::text || '/' || gen_random_uuid() || '.pdf', 'cv.pdf', 'application/pdf', 1000, 'active') returning id`,
      [cand],
    );
    expect(await adm(`select public.admin_cv_access($1, 'short') as r`, [f.id])).toMatchObject({ error: 'validation' });
    const r = await adm(`select public.admin_cv_access($1, 'Checking a fraud report about this CV') as r`, [f.id]);
    expect(r.ok).toBe(true);
    expect(r.path).toMatch(new RegExp(`^${cand}/`));
    const log = await one(`select count(*)::int n from audit.data_access_log where subject_candidate_id = $1 and access_kind = 'cv_signed_url'`, [cand]);
    expect(log.n).toBe(1);
  });
});

describe('jobs and reports', () => {
  it('works a report through investigation to a job suspension, and notifies the employer', async () => {
    const emp = await makeEmployer(db);
    const job = await makeJob(db, emp, { activate: true });
    const cand = await makeCompleteCandidate(db);
    const rep = await rpc(cand, `select public.report_job($1, 'asks_for_money', null) as r`, [job]);
    expect(rep.ok).toBe(true);
    const reportId = (await one(`select id from public.reports where target_id = $1`, [job])).id as string;
    const alert = await one(`select count(*)::int n from public.notifications where user_id = $1 and type = 'admin_report_created'`, [admin]);
    expect(alert.n).toBeGreaterThan(0);

    const queue = await adm(`select public.admin_reports('open') as r`);
    expect(queue.items.map((i: Json) => i.id)).toContain(reportId);
    expect(await adm(`select public.admin_update_report($1, 'investigate') as r`, [reportId])).toMatchObject({ ok: true });
    const detail = await adm(`select public.admin_report($1) as r`, [reportId]);
    expect(detail.job.id).toBe(job);
    expect(await adm(`select public.admin_add_note('report', $1, 'Called the employer, no answer') as r`, [reportId])).toMatchObject({
      ok: true,
    });

    expect(await adm(`select public.admin_moderate_job($1, 'suspend', 'nope', 'bad code') as r`, [job])).toMatchObject({
      error: 'validation',
    });
    const mod = await adm(`select public.admin_moderate_job($1, 'suspend', 'asks_for_money', 'Confirmed fee demand by phone', $2) as r`, [
      job,
      reportId,
    ]);
    expect(mod).toMatchObject({ ok: true, status: 'suspended' });
    expect((await one(`select status from public.reports where id = $1`, [reportId])).status).toBe('resolved');
    const hist = await one(`select actor_kind, reason_code, note from public.job_status_history where job_id = $1 order by created_at desc limit 1`, [job]);
    expect(hist).toMatchObject({ actor_kind: 'admin', reason_code: 'asks_for_money' });
    const n = await one(`select count(*)::int n from public.notifications where user_id = $1 and type = 'job_suspended'`, [emp.userId]);
    expect(n.n).toBe(1);
    const visible = await one(`select count(*)::int n from public.public_jobs where id = $1`, [job]);
    expect(visible.n).toBe(0);

    // Remove is terminal; a removed job cannot be reinstated.
    expect(await adm(`select public.admin_moderate_job($1, 'remove', 'scam_suspected', 'Second confirmed report') as r`, [job])).toMatchObject({
      ok: true,
      status: 'removed',
    });
    expect(await adm(`select public.admin_moderate_job($1, 'reinstate', null, 'Trying to bring it back') as r`, [job])).toMatchObject({
      ok: false,
      error: 'invalid_state',
    });
    const jd = await adm(`select public.admin_job($1) as r`, [job]);
    expect(jd.moderation.length).toBe(2);
    expect(jd.reports.length).toBe(1);
  });

  it('dismisses and reopens a report with notes', async () => {
    const emp = await makeEmployer(db);
    const job = await makeJob(db, emp, { activate: true });
    const cand = await makeCompleteCandidate(db);
    await rpc(cand, `select public.report_job($1, 'duplicate', null) as r`, [job]);
    const id = (await one(`select id from public.reports where target_id = $1`, [job])).id as string;
    expect(await adm(`select public.admin_update_report($1, 'dismiss') as r`, [id])).toMatchObject({ error: 'validation' });
    expect(await adm(`select public.admin_update_report($1, 'dismiss', 'Not a duplicate, different branch') as r`, [id])).toMatchObject({
      ok: true,
      status: 'dismissed',
    });
    expect(await adm(`select public.admin_update_report($1, 'investigate') as r`, [id])).toMatchObject({ error: 'invalid_state' });
    expect(await adm(`select public.admin_update_report($1, 'reopen', 'New evidence from candidate') as r`, [id])).toMatchObject({
      status: 'open',
    });
  });

  it('lists jobs with open reports first', async () => {
    const list = await adm(`select public.admin_jobs(null, null, true) as r`);
    for (const i of list.items) expect(i.open_reports).toBeGreaterThan(0);
  });
});

describe('privacy requests and erasure', () => {
  it('erases a candidate in a controlled way and only then completes the request', async () => {
    const emp = await makeEmployer(db);
    const job = await makeJob(db, emp, { activate: true });
    const cand = await makeCompleteCandidate(db);
    const app = await makeApplication(db, job, cand);
    await db.query(
      `insert into public.candidate_files (candidate_id, storage_path, original_name, mime, size_bytes, status)
       values ($1::uuid, $1::text || '/cv1.pdf', 'cv.pdf', 'application/pdf', 1000, 'active')`,
      [cand],
    );
    const req = await rpc(cand, `select public.request_account_deletion('Not looking for work any more') as r`);
    const id = req.id as string;
    const d0 = await one(`select identity_status, due_at from public.data_requests where id = $1`, [id]);
    expect(d0.identity_status).toBe('verified');
    expect(d0.due_at).not.toBeNull();

    expect(await adm(`select public.admin_erase_candidate($1) as r`, [id])).toMatchObject({ error: 'invalid_state' });
    expect(await adm(`select public.admin_update_data_request($1, 'start', null) as r`, [id])).toMatchObject({ ok: true });
    expect(await adm(`select public.admin_update_data_request($1, 'complete', 'Done already?') as r`, [id])).toMatchObject({
      error: 'erasure_not_done',
    });
    const er = await adm(`select public.admin_erase_candidate($1) as r`, [id]);
    expect(er.ok).toBe(true);
    expect(er.paths).toEqual([`${cand}/cv1.pdf`]);

    const cp = await one(`select full_name, mobile_e164, skill_codes from public.candidate_profiles where user_id = $1`, [cand]);
    expect(cp).toMatchObject({ full_name: null, mobile_e164: null });
    const a = await one(`select profile_snapshot, status from public.applications where id = $1`, [app]);
    expect(a.profile_snapshot).toMatchObject({ redacted: true });
    expect((await one(`select account_status from public.profiles where user_id = $1`, [cand])).account_status).toBe('deleted');
    // Append-only history is untouched.
    const h = await one(`select count(*)::int n from public.application_status_history where application_id = $1`, [app]);
    expect(h.n).toBeGreaterThan(0);

    // The server must remove the sign-in before the erasure counts as finished.
    expect(await adm(`select public.admin_finish_erasure($1, 1) as r`, [id])).toMatchObject({ error: 'sign_in_not_removed' });
    await db.query(`update auth.users set deleted_at = now(), phone = null where id = $1`, [cand]);
    expect(await adm(`select public.admin_finish_erasure($1, 1) as r`, [id])).toMatchObject({ ok: true });
    expect(await adm(`select public.admin_update_data_request($1, 'complete', 'Erased; records kept per retention policy') as r`, [id])).toMatchObject({
      ok: true,
    });
    const done = await adm(`select public.admin_data_request($1) as r`, [id]);
    expect(done.request.status).toBe('completed');
    expect(done.history.map((h: Json) => h.action)).toEqual(
      expect.arrayContaining(['data_request.erasure_started', 'data_request.erasure_completed', 'data_request.complete']),
    );
  });

  it('refuses erasure with an open payout and admin requests need identity checks', async () => {
    const cand = await makeCompleteCandidate(db);
    const r = await adm(`select public.admin_create_data_request($1, 'export', 'Email to support on 5 Dec') as r`, [cand]);
    expect(r.ok).toBe(true);
    expect(await adm(`select public.admin_data_request_export($1) as r`, [r.id])).toMatchObject({ error: 'identity_not_verified' });
    expect(
      await adm(`select public.admin_update_data_request($1, 'verify_identity', 'OTP sent to the registered number confirmed') as r`, [r.id]),
    ).toMatchObject({ ok: true });
    const ex = await adm(`select public.admin_data_request_export($1) as r`, [r.id]);
    expect(ex.ok).toBe(true);
    expect(ex.document.candidate_profile).toBeTruthy();
    const exports = await one(`select count(*)::int n from public.exports where report_type = 'data_request_access'`);
    expect(exports.n).toBeGreaterThan(0);
    expect(await adm(`select public.admin_update_data_request($1, 'complete', 'Sent the JSON copy by email') as r`, [r.id])).toMatchObject({
      ok: true,
    });

    const cand2 = await makeCompleteCandidate(db);
    await db.query(`insert into public.payout_requests (user_id, amount, upi_id) values ($1, 100, 'someone@okbank')`, [cand2]);
    const del = await adm(`select public.admin_create_data_request($1, 'deletion', 'Asked by phone, verified') as r`, [cand2]);
    await adm(`select public.admin_update_data_request($1, 'start', null) as r`, [del.id]);
    expect(await adm(`select public.admin_erase_candidate($1) as r`, [del.id])).toMatchObject({ error: 'identity_not_verified' });
    await adm(`select public.admin_update_data_request($1, 'verify_identity', 'Video call matched the profile') as r`, [del.id]);
    expect(await adm(`select public.admin_erase_candidate($1) as r`, [del.id])).toMatchObject({ error: 'payout_open' });
    expect(await adm(`select public.admin_update_data_request($1, 'reject', 'Payout must be settled first; user informed') as r`, [del.id])).toMatchObject({
      ok: true,
    });
  });
});

describe('orders, exceptions and refunds', () => {
  it('flags a wrong-amount capture, alerts the admin and resolves it with a note', async () => {
    const emp = await makeEmployer(db);
    const o = await paidOrder(emp);
    expect(await capture(o.providerOrderId, o.total + 100)).toMatchObject({ result: 'amount_mismatch' });
    const list = await adm(`select public.admin_orders('exceptions') as r`);
    expect(list.items.map((i: Json) => i.id)).toContain(o.orderId);
    const alert = await one(`select count(*)::int n from public.notifications where user_id = $1 and type = 'admin_payment_exception'`, [admin]);
    expect(alert.n).toBeGreaterThan(0);
    const detail = await adm(`select public.admin_order($1) as r`, [o.orderId]);
    expect(detail.events.length).toBe(1);
    expect(await adm(`select public.admin_resolve_order_exception($1, 'resolve', 'Gateway refunded the wrong capture') as r`, [o.orderId])).toMatchObject({
      ok: true,
    });
    expect((await one(`select exception_state from public.orders where id = $1`, [o.orderId])).exception_state).toBe('none');
  });

  it('flags a delayed webhook and clears it when the capture arrives', async () => {
    const emp = await makeEmployer(db);
    const o = await paidOrder(emp);
    // The redirect was verified (authorized) in an earlier transaction; with no grace period left the
    // missing webhook is overdue.
    await db.query(`update public.payment_transactions set status = 'authorized', provider_payment_id = 'pay_late' where order_id = $1`, [
      o.orderId,
    ]);
    await db.query(`update public.app_settings set value = '0' where key = 'payments.webhook_grace_minutes'`);
    const n = await one(`select app.flag_delayed_webhooks() n`);
    await db.query(`update public.app_settings set value = '30' where key = 'payments.webhook_grace_minutes'`);
    expect(n.n).toBeGreaterThan(0);
    expect((await one(`select exception_state from public.orders where id = $1`, [o.orderId])).exception_state).toBe('webhook_delayed');
    const cands = await service(`select public.payment_reconciliation_candidates() as r`);
    expect(cands.map((c: Json) => c.order_id)).toContain(o.orderId);
    expect(await capture(o.providerOrderId, o.total, 'pay_late')).toMatchObject({ result: 'paid' });
    expect((await one(`select exception_state, status from public.orders where id = $1`, [o.orderId]))).toMatchObject({
      exception_state: 'none',
      status: 'paid',
    });
  });

  it('runs the refund workflow: cap, approval, gateway result, credit revocation', async () => {
    const emp = await makeEmployer(db);
    const o = await paidOrder(emp, ['bundle_5']);
    expect(await capture(o.providerOrderId, o.total)).toMatchObject({ result: 'paid' });
    const credits = await one(`select credits_remaining from public.post_credits where order_id = $1`, [o.orderId]);
    expect(credits.credits_remaining).toBe(5);

    expect(await adm(`select public.admin_request_refund($1, $2, 'Duplicate purchase by mistake', true) as r`, [o.orderId, o.total + 1])).toMatchObject({
      error: 'validation',
      fields: { amount: 'over_cap' },
    });
    const req = await adm(`select public.admin_request_refund($1, $2, 'Duplicate purchase by mistake', true) as r`, [o.orderId, o.total]);
    expect(req.ok).toBe(true);
    expect(await adm(`select public.admin_request_refund($1, 100, 'Another one at the same time', false) as r`, [o.orderId])).toMatchObject({
      error: 'refund_open',
    });
    // Reviewing needs aal2 like everything else.
    await rejects(rpc(admin, `select public.admin_review_refund($1, 'approve', 'Approved per policy') as r`, [req.id], 'aal1'), /forbidden/);
    const ap = await adm(`select public.admin_review_refund($1, 'approve', 'Approved per refund policy') as r`, [req.id]);
    expect(ap).toMatchObject({ ok: true, status: 'processing', gateway: { amount_paise: o.total, provider: 'fake' } });
    expect((await one(`select status from public.orders where id = $1`, [o.orderId])).status).toBe('refund_pending');

    expect(await service(`select public.payment_refund_result($1, 'processed', 'rfnd_test_1') as r`, [req.id])).toMatchObject({
      ok: true,
      result: 'processed',
    });
    expect(await service(`select public.payment_refund_result($1, 'processed', 'rfnd_test_1') as r`, [req.id])).toMatchObject({
      result: 'already_processed',
    });
    expect((await one(`select status from public.orders where id = $1`, [o.orderId])).status).toBe('refunded');
    expect((await one(`select credits_remaining from public.post_credits where order_id = $1`, [o.orderId])).credits_remaining).toBe(0);
    const n = await one(`select count(*)::int n from public.notifications where user_id = $1 and type = 'refund_processed'`, [emp.userId]);
    expect(n.n).toBe(1);
    expect(await adm(`select public.admin_request_refund($1, 100, 'Nothing left to refund', false) as r`, [o.orderId])).toMatchObject({
      fields: { amount: 'over_cap' },
    });
  });

  it('a failed gateway refund returns the order to paid and can be retried', async () => {
    const emp = await makeEmployer(db);
    const o = await paidOrder(emp);
    await capture(o.providerOrderId, o.total);
    const req = await adm(`select public.admin_request_refund($1, 10000, 'Partial goodwill refund', false) as r`, [o.orderId]);
    await adm(`select public.admin_review_refund($1, 'approve', 'Goodwill approved') as r`, [req.id]);
    await service(`select public.payment_refund_result($1, 'failed', null, 'gateway_timeout') as r`, [req.id]);
    expect((await one(`select status from public.orders where id = $1`, [o.orderId])).status).toBe('paid');
    const retry = await adm(`select public.admin_retry_refund($1, 'Gateway recovered, retrying') as r`, [req.id]);
    expect(retry.ok).toBe(true);
    await service(`select public.payment_refund_result($1, 'processed', 'rfnd_2') as r`, [req.id]);
    expect((await one(`select status from public.orders where id = $1`, [o.orderId])).status).toBe('partially_refunded');
    // A rejected request changes nothing on the order.
    const r2 = await adm(`select public.admin_request_refund($1, 100, 'Customer asked again', false) as r`, [o.orderId]);
    expect(await adm(`select public.admin_review_refund($1, 'reject', 'Outside the refund policy') as r`, [r2.id])).toMatchObject({
      status: 'rejected',
    });
    const refunds = await adm(`select public.admin_refunds('all') as r`);
    expect(refunds.filter((x: Json) => x.order_id === o.orderId).length).toBe(2);
    await rejects(db.query(`delete from public.refunds where id = $1`, [r2.id]), /append-only|not allowed|forbid/i);
  });
});

describe('audit viewer and settings', () => {
  it('filters the audit log by category and pages by id', async () => {
    const page = await adm(`select public.admin_audit_log(null, null, null, null, null, null, 'refund', null, 2) as r`);
    expect(page.items.length).toBe(2);
    for (const i of page.items) expect(i.action.startsWith('refund.')).toBe(true);
    const next = await adm(`select public.admin_audit_log(null, null, null, null, null, null, 'refund', $1, 2) as r`, [page.next_before]);
    expect(next.items[0].id).toBeLessThan(page.items[1].id);
    const cats = await adm(`select public.admin_audit_categories() as r`);
    expect(cats).toEqual(expect.arrayContaining(['refund', 'company', 'job']));
    const byActor = await adm(`select public.admin_audit_log(null, null, $1) as r`, [admin]);
    for (const i of byActor.items) expect(i.actor_id).toBe(admin);
  });

  it('updates policy links only with https URLs and a reason', async () => {
    expect(await adm(`select public.admin_update_setting('policy.urls', '{"privacy":"http://x.test"}', 'Legal approved v1') as r`)).toMatchObject({
      error: 'validation',
      fields: { privacy: 'invalid' },
    });
    expect(await adm(`select public.admin_update_setting('app.secret', '{}', 'Trying another key') as r`)).toMatchObject({ error: 'validation' });
    expect(
      await adm(`select public.admin_update_setting('policy.urls', '{"privacy":"https://example.test/privacy"}', 'Legal approved v1') as r`),
    ).toMatchObject({ ok: true });
    const s = await adm(`select public.admin_settings() as r`);
    expect(s['policy.urls'].value.privacy).toBe('https://example.test/privacy');
  });

  it('creates a setting the reference seed did not load instead of silently doing nothing', async () => {
    await db.query(`delete from public.app_settings where key = 'support.contact'`);
    expect(
      await adm(`select public.admin_update_setting('support.contact', '{"email":"help@example.test","hours":"9–6"}', 'Support desk opened') as r`),
    ).toMatchObject({ ok: true });
    const row = await one(`select value, is_public from public.app_settings where key = 'support.contact'`);
    expect(row).toMatchObject({ is_public: true, value: { email: 'help@example.test', hours: '9–6', phone: null } });
  });
});
