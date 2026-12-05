// Release Phase 4: refund webhooks, refund reconciliation, scheduled-job health and the outbound
// message delivery log. Gateway entry points are service-role only. Synthetic data, fake provider.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, rejects, rows } from '../src/harness';
import { claims, jobPayload, makeAdmin, makeEmployer } from '../src/fixtures';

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

/** A paid order with an approved refund waiting on the gateway (status processing). */
async function refundInFlight(amount?: number) {
  const emp = await makeEmployer(db);
  const save = await rpc(emp.userId, `select public.save_job(null, $1) as r`, [await jobPayload(db)]);
  const co = await rpc(emp.userId, `select public.create_checkout($1, $2, $3) as r`, [
    save.job_id,
    JSON.stringify([{ code: 'standard_post', quantity: 1 }]),
    randomUUID(),
  ]);
  const state = await service(`select public.payment_order_state($1) as r`, [co.order_id]);
  const providerOrderId = `fake_order_${randomUUID()}`;
  await service(`select public.payment_attach_provider_order($1, 'fake', $2, $3) as r`, [co.order_id, providerOrderId, state.total_paise]);
  const payment = { id: `pay_${randomUUID()}`, order_id: providerOrderId, amount: Number(state.total_paise), currency: 'INR', status: 'captured' };
  await service(`select public.payment_process_event('fake', $1, 'payment.captured', $2, $3) as r`, [
    `evt_${randomUUID()}`,
    JSON.stringify({ event: 'payment.captured', payment }),
    JSON.stringify(payment),
  ]);
  const total = Number(state.total_paise);
  const req = await adm(`select public.admin_request_refund($1, $2, 'Customer cancelled the posting', false) as r`, [
    co.order_id,
    amount ?? total,
  ]);
  await adm(`select public.admin_review_refund($1, 'approve', 'Approved per refund policy') as r`, [req.id]);
  return { emp, orderId: co.order_id as string, refundId: req.id as string, amount: amount ?? total, paymentId: payment.id };
}

const refundEvent = (type: string, refund: Json, eventId = `evt_${randomUUID()}`) =>
  service(`select public.payment_process_refund_event('fake', $1, $2, $3, $4) as r`, [
    eventId,
    type,
    JSON.stringify({ event: type, refund }),
    JSON.stringify(refund),
  ]);

describe('refund webhooks', () => {
  it('are not callable by signed-in users', async () => {
    await rejects(adm(`select public.payment_process_refund_event('fake', 'x', 'refund.processed', '{}', '{}') as r`), /permission denied/);
    await rejects(adm(`select public.payment_pending_refunds() as r`), /permission denied/);
    await rejects(adm(`select public.scheduled_jobs_status() as r`), /permission denied/);
    await rejects(adm(`select public.record_message_delivery('email', 't', 'p', repeat('a', 64), 'sent') as r`), /permission denied/);
  });

  it('created → pending, processed → refunded, and a redelivery is a no-op', async () => {
    const f = await refundInFlight();
    const base = { id: 'rfnd_wh_1', payment_id: f.paymentId, amount: f.amount, samarth_refund_id: f.refundId };
    expect(await refundEvent('refund.created', { ...base, status: 'pending' })).toMatchObject({ result: 'pending' });
    expect((await one(`select provider_refund_id, status from public.refunds where id = $1`, [f.refundId]))).toMatchObject({
      provider_refund_id: 'rfnd_wh_1',
      status: 'processing',
    });
    const evt = `evt_${randomUUID()}`;
    expect(await refundEvent('refund.processed', { ...base, status: 'processed' }, evt)).toMatchObject({ result: 'processed' });
    expect(await refundEvent('refund.processed', { ...base, status: 'processed' }, evt)).toMatchObject({ result: 'duplicate_event' });
    // A second, distinct delivery of the same outcome is recognised as already done.
    expect(await refundEvent('refund.processed', { ...base, status: 'processed' })).toMatchObject({ result: 'already_processed' });
    expect((await one(`select status from public.orders where id = $1`, [f.orderId])).status).toBe('refunded');
    const detail = await adm(`select public.admin_order($1) as r`, [f.orderId]);
    // created, processed, processed again: the duplicate delivery stored nothing.
    expect(detail.events.filter((e: Json) => String(e.event_type).startsWith('refund.')).length).toBe(3);
    const n = await one(`select count(*)::int n from public.notifications where user_id = $1 and type = 'refund_processed'`, [f.emp.userId]);
    expect(n.n).toBe(1);
  });

  it('finds the refund by gateway id when our id is missing', async () => {
    const f = await refundInFlight(10000);
    await service(`select public.payment_refund_result($1, 'pending', 'rfnd_by_gateway') as r`, [f.refundId]);
    expect(await refundEvent('refund.failed', { id: 'rfnd_by_gateway', amount: 10000, error: 'BAD_REQUEST_ERROR' })).toMatchObject({
      result: 'failed',
    });
    expect((await one(`select status, error from public.refunds where id = $1`, [f.refundId]))).toMatchObject({
      status: 'failed',
      error: 'BAD_REQUEST_ERROR',
    });
    expect((await one(`select status from public.orders where id = $1`, [f.orderId])).status).toBe('paid');
  });

  it('refuses a mismatched amount or gateway id and alerts the Admin', async () => {
    const f = await refundInFlight(10000);
    await service(`select public.payment_refund_result($1, 'pending', 'rfnd_real') as r`, [f.refundId]);
    expect(
      await refundEvent('refund.processed', { id: 'rfnd_real', amount: 99999, samarth_refund_id: f.refundId }),
    ).toMatchObject({ result: 'amount_mismatch' });
    expect(
      await refundEvent('refund.processed', { id: 'rfnd_other', amount: 10000, samarth_refund_id: f.refundId }),
    ).toMatchObject({ result: 'refund_id_mismatch' });
    expect((await one(`select status from public.refunds where id = $1`, [f.refundId])).status).toBe('processing');
    const alerts = await one(`select count(*)::int n from public.notifications where user_id = $1 and type = 'admin_refund_failed'`, [admin]);
    expect(alerts.n).toBeGreaterThanOrEqual(2);
    expect(await refundEvent('refund.processed', { id: 'nope', amount: 1 })).toMatchObject({ result: 'unknown_refund' });
    expect(await refundEvent('refund.speed_changed', { id: 'rfnd_real', amount: 10000 })).toMatchObject({ result: 'unhandled_event' });
  });

  it('lists refunds still waiting on the gateway for reconciliation', async () => {
    const f = await refundInFlight(5000);
    await service(`select public.payment_refund_result($1, 'pending', 'rfnd_slow') as r`, [f.refundId]);
    expect((await service(`select public.payment_pending_refunds(15) as r`)).map((r: Json) => r.refund_id)).not.toContain(f.refundId);
    await db.query(`alter table public.refunds disable trigger refunds_touch`);
    await db.query(`update public.refunds set updated_at = now() - interval '1 hour' where id = $1`, [f.refundId]);
    await db.query(`alter table public.refunds enable trigger refunds_touch`);
    const due = await service(`select public.payment_pending_refunds(15) as r`);
    expect(due.find((r: Json) => r.refund_id === f.refundId)).toMatchObject({
      provider: 'fake',
      provider_refund_id: 'rfnd_slow',
      provider_payment_id: f.paymentId,
      amount_paise: 5000,
    });
  });
});

describe('job health and delivery log', () => {
  it('reports pg_cron as absent in the test database', async () => {
    expect(await service(`select public.scheduled_jobs_status() as r`)).toEqual({ pg_cron: false, jobs: [] });
  });

  it('records deliveries without addresses and validates the fields', async () => {
    const hash = 'a'.repeat(64);
    const id = await service(`select public.record_message_delivery('email', 'team_invitation', 'resend', $1, 'sent', 'msg_1') as r`, [hash]);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    await rejects(service(`select public.record_message_delivery('email', 'x', 'resend', 'someone@example.com', 'sent') as r`), /check/);
    await rejects(service(`select public.record_message_delivery('fax', 'x', 'resend', $1, 'sent') as r`, [hash]), /check/);
    await rejects(
      as(db, claims.user(admin, 'aal2'), (tx) => rows(tx, `select * from public.message_deliveries`)),
      /permission denied/,
    );
  });
});
