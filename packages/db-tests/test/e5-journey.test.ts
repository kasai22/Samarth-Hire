// E5 walkthrough with synthetic data: employer creates a job → selects a package → test payment →
// verified webhook → job published → posting credits updated → receipt. Each step's state is
// recorded and asserted; run with `--reporter=verbose` to print the journey.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, rows } from '../src/harness';
import { claims, jobPayload, makeEmployer } from '../src/fixtures';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rpc = (u: string, sql: string, p: unknown[] = []) =>
  as(db, claims.user(u), async (tx) => (await rows<{ r: Json }>(tx, sql, p))[0]!.r, { commit: true });
const service = (sql: string, p: unknown[] = []) =>
  as(db, { role: 'service_role' }, async (tx) => (await rows<{ r: Json }>(tx, sql, p))[0]!.r, { commit: true });
const jobStatus = async (id: string) =>
  (await db.query<{ status: string }>(`select status from public.jobs where id = $1`, [id])).rows[0]!.status;

it('journey: create job → bundle checkout → test payment → webhook → published → credits → receipt', async () => {
  const log: string[] = [];
  const step = (s: string) => log.push(`${String(log.length + 1).padStart(2)}. ${s}`);
  const emp = await makeEmployer(db);

  const job = (await rpc(emp.userId, `select public.save_job(null, $1) as r`, [await jobPayload(db, { title: 'Delivery executive (synthetic)' })])).job_id;
  step(`Employer saves job "Delivery executive (synthetic)" → status ${await jobStatus(job)}`);

  const options = await rpc(emp.userId, `select public.employer_checkout($1) as r`, [job]);
  step(`Checkout options: ${(options.packages as Json[]).map((p) => `${p.code} ₹${p.price_paise / 100}`).join(', ')}; credits ${options.credits_remaining}; publish errors ${JSON.stringify(options.publish_errors)}`);

  const order = await rpc(emp.userId, `select public.create_checkout($1, '[{"code":"bundle_5","quantity":1}]', $2) as r`, [job, randomUUID()]);
  step(`Selects 5-post package → order ${order.order_number}, total ₹${order.total_paise / 100} (₹1,499 + 18% GST) → job ${await jobStatus(job)}`);

  const po = `fake_order_${randomUUID().slice(0, 8)}`;
  await service(`select public.payment_attach_provider_order($1, 'fake', $2, $3) as r`, [order.order_id, po, order.total_paise]);
  step(`Payment server opens test checkout (fake provider order ${po})`);

  const pay = `fake_pay_${randomUUID().slice(0, 8)}`;
  const cb = await service(`select public.payment_record_callback('fake', $1, $2) as r`, [po, pay]);
  step(`Browser success redirect (signature verified) → order still ${cb.order_status}, job still ${await jobStatus(job)}`);
  expect(await jobStatus(job)).toBe('payment_pending');

  const hook = await service(`select public.payment_process_event('fake', $1, 'payment.captured', '{}', $2) as r`, [
    `evt_${randomUUID().slice(0, 8)}`,
    JSON.stringify({ id: pay, order_id: po, amount: order.total_paise, currency: 'INR', method: 'upi' }),
  ]);
  step(`Verified webhook payment.captured → ${hook.result}`);
  expect(hook.result).toBe('paid');

  step(`Job status → ${await jobStatus(job)}`);
  expect(await jobStatus(job)).toBe('active');

  const billing = await rpc(emp.userId, `select public.employer_billing() as r`);
  step(`Credits: purchased ${billing.credits.purchased}, used ${billing.credits.used}, remaining ${billing.credits.remaining}; ledger ${(billing.ledger as Json[]).map((l) => `${l.reason} ${l.delta > 0 ? '+' : ''}${l.delta}→${l.balance_after}`).reverse().join(', ')}`);
  expect(billing.credits).toMatchObject({ purchased: 5, used: 1, remaining: 4 });

  const receipt = await rpc(emp.userId, `select public.employer_order($1) as r`, [order.order_id]);
  step(`Receipt ${receipt.order.order_number}: subtotal ₹${receipt.order.subtotal_paise / 100}, GST ₹${receipt.order.tax_paise / 100}, total ₹${receipt.order.total_paise / 100}, paid by ${receipt.payment.method} ref ${receipt.payment.payment_ref}`);
  const note = await db.query<{ type: string }>(`select type from public.notifications where user_id = $1`, [emp.userId]);
  step(`Employer notification: ${note.rows.map((n) => n.type).join(', ')}`);
  expect(note.rows.map((n) => n.type)).toContain('payment_confirmed');

  console.log(`\nE5 journey (synthetic data)\n${log.join('\n')}\n`);
});
