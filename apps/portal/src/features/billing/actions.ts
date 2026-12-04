'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { dbFieldErrors, formText, type FormState } from '@/lib/forms';
import { checkoutErrorKey, checkoutLines, isPackageCode } from '@/lib/payments';
import { isForbidden } from '@/lib/team';
import { logger } from '@/server/logger';
import { recordCheckoutCallback, runFakePayment, type FakePaymentMode } from '@/server/payments';
import { userClient } from '@/server/supabase';

// Checkout and credit actions (brief §7–§9). The database prices every order and re-checks every
// permission; payment results are recorded only by the payment server (src/server/payments.ts).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unavailable: FormState = { status: 'error', error: 'shell.configRequired' };
type Rpc = { ok: boolean; error?: string; order_id?: string; fields?: Record<string, string> };

function fail(code: string | undefined, fields?: Record<string, string>): FormState {
  return { status: 'error', error: checkoutErrorKey(code), fields: fields ? dbFieldErrors(fields) : undefined };
}

/** Publish (standard post or bundle, optionally featured), feature a live job, or use a credit. */
export async function startJobCheckout(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const jobId = formText(form, 'jobId', 64);
  const plan = formText(form, 'plan', 40);
  const featured = formText(form, 'featured', 40);
  const key = formText(form, 'idempotencyKey', 64);
  if (!UUID.test(jobId)) return fail('not_found');
  if (!plan) return { status: 'error', fields: { plan: 'validation.required' } };

  if (plan === 'credit') {
    const { data, error } = await supabase.rpc('publish_with_credit', { p_job: jobId });
    if (error) return fail(isForbidden(error) ? 'forbidden' : undefined);
    const r = data as Rpc;
    if (!r.ok) return fail(r.error);
    revalidatePath('/jobs');
    revalidatePath('/billing');
    redirect(`/jobs/${jobId}?published=1`);
  }

  if ((plan !== 'featured_only' && !isPackageCode(plan)) || (featured && !isPackageCode(featured))) {
    return fail('invalid_combination');
  }
  const lines = plan === 'featured_only' ? (featured ? [{ code: featured, quantity: 1 }] : []) : checkoutLines(plan, featured || null);
  if (lines.length === 0) return { status: 'error', fields: { featured: 'validation.required' } };
  const { data, error } = await supabase.rpc('create_checkout', {
    p_job: jobId,
    p_lines: lines,
    p_idempotency: UUID.test(key) ? key : randomUUID(),
  });
  if (error) {
    logger.error('billing.checkout_failed', { code: error.code });
    return fail(isForbidden(error) ? 'forbidden' : undefined);
  }
  const r = data as Rpc;
  if (!r.ok) {
    if (r.error === 'open_order' && r.order_id) redirect(`/billing/orders/${r.order_id}`);
    return fail(r.error, r.error === 'not_ready' ? r.fields : undefined);
  }
  revalidatePath(`/jobs/${jobId}`);
  redirect(`/billing/orders/${r.order_id}`);
}

/** Buy a credit bundle without publishing a job. */
export async function buyBundle(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const code = formText(form, 'code', 40);
  const quantity = Number(formText(form, 'quantity', 2) || '1');
  const key = formText(form, 'idempotencyKey', 64);
  if (!isPackageCode(code) || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    return fail('invalid_combination');
  }
  const { data, error } = await supabase.rpc('create_checkout', {
    p_job: null,
    p_lines: [{ code, quantity }],
    p_idempotency: UUID.test(key) ? key : randomUUID(),
  });
  if (error) return fail(isForbidden(error) ? 'forbidden' : undefined);
  const r = data as Rpc;
  if (!r.ok) return fail(r.error);
  redirect(`/billing/orders/${r.order_id}`);
}

export async function cancelOrder(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const orderId = formText(form, 'orderId', 64);
  if (!UUID.test(orderId)) return fail('not_found');
  const { data, error } = await supabase.rpc('cancel_checkout', { p_order: orderId });
  if (error) return fail(isForbidden(error) ? 'forbidden' : undefined);
  const r = data as Rpc;
  if (!r.ok) return fail(r.error);
  revalidatePath(`/billing/orders/${orderId}`);
  revalidatePath('/jobs');
  return { status: 'success', message: 'billing.order.cancelled' };
}

const FAKE_MODES: readonly FakePaymentMode[] = ['success', 'success_delayed', 'deliver', 'fail', 'wrong_amount'];

/** Development checkout (fake provider only): pays through the same signed callback + webhook path. */
export async function payWithFakeProvider(_prev: FormState, form: FormData): Promise<FormState> {
  const orderId = formText(form, 'orderId', 64);
  const mode = formText(form, 'mode', 20) as FakePaymentMode;
  if (!UUID.test(orderId) || !FAKE_MODES.includes(mode)) return fail('not_found');
  const r = await runFakePayment(orderId, mode);
  revalidatePath(`/billing/orders/${orderId}`);
  revalidatePath('/billing');
  if (!r.ok) return fail(r.error);
  return { status: 'success', message: `billing.fake.done.${mode}` };
}

/** Razorpay Checkout success handler: verify the signature and record it. The webhook confirms payment. */
export async function confirmRazorpayPayment(input: {
  orderId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<{ ok: boolean; error?: string }> {
  const clean = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_]{1,100}$/.test(v) ? v : null);
  const providerOrderId = clean(input.razorpayOrderId);
  const providerPaymentId = clean(input.razorpayPaymentId);
  const signature = typeof input.razorpaySignature === 'string' && /^[0-9a-f]{64}$/.test(input.razorpaySignature) ? input.razorpaySignature : null;
  if (!UUID.test(input.orderId) || !providerOrderId || !providerPaymentId || !signature) {
    return { ok: false, error: 'signature' };
  }
  const r = await recordCheckoutCallback({ providerOrderId, providerPaymentId, signature });
  revalidatePath(`/billing/orders/${input.orderId}`);
  return r;
}
