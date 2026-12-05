import 'server-only';
// Payment server (ARCHITECTURE §6). Runs only on the server with the service role, after verifying
// provider signatures. It records what happened; the database decides what that means (paid,
// fulfilled, flagged). The browser's success redirect is recorded as a verified callback and never
// publishes anything: only a verified webhook marks an order paid.
import { randomUUID } from 'node:crypto';
import { fakeWebhookBody, parseProviderEvent } from '@/lib/payments';
import { adapters } from './adapters';
import { FakePaymentProvider, RazorpayTestProvider } from './adapters/payments';
import { logger } from './logger';
import { serviceClient, userClient } from './supabase';

export type CheckoutSession =
  | { ok: true; provider: 'fake' | 'razorpay'; providerOrderId: string; amountPaise: number; keyId?: string }
  | { ok: false; error: string };

interface OrderState {
  order_id: string;
  status: string;
  total_paise: number;
  expires_at: string;
  txn: {
    provider: string;
    provider_order_id: string;
    status: string;
    amount_paise: number;
    provider_payment_id: string | null;
  } | null;
}

/** Can the signed-in user pay this order? Checked with their own session (RLS + company permission). */
async function userCanPay(orderId: string): Promise<boolean> {
  const supabase = await userClient();
  if (!supabase) return false;
  const { data, error } = await supabase.rpc('employer_order', { p_order: orderId });
  if (error || !data) return false;
  return Boolean((data as { can: { pay: boolean } }).can.pay);
}

/** Opens (or reopens) the provider order for one of our orders, for the amount the database priced. */
export async function openCheckout(orderId: string): Promise<CheckoutSession> {
  if (!(await userCanPay(orderId))) return { ok: false, error: 'not_payable' };
  const provider = adapters().payments;
  const db = serviceClient();
  const { data: stateData, error } = await db.rpc('payment_order_state', { p_order: orderId });
  if (error || !stateData) return { ok: false, error: 'not_found' };
  const state = stateData as OrderState;
  const keyId = provider instanceof RazorpayTestProvider ? provider.publicKeyId : undefined;
  if (state.txn && state.txn.provider === provider.name) {
    return { ok: true, provider: provider.name, providerOrderId: state.txn.provider_order_id, amountPaise: state.txn.amount_paise, keyId };
  }
  let created;
  try {
    created = await provider.createOrder({ orderId, amountPaise: Number(state.total_paise), currency: 'INR' });
  } catch (e) {
    logger.error('payments.create_order_failed', { provider: provider.name, error: (e as Error).message });
    return { ok: false, error: 'provider' };
  }
  const { data, error: attachError } = await db.rpc('payment_attach_provider_order', {
    p_order: orderId,
    p_provider: provider.name,
    p_provider_order_id: created.providerOrderId,
    p_amount: created.amountPaise,
  });
  const r = data as { ok: boolean; error?: string; provider_order_id?: string; amount_paise?: number } | null;
  if (attachError || !r?.ok) return { ok: false, error: r?.error ?? 'provider' };
  return { ok: true, provider: provider.name, providerOrderId: r.provider_order_id!, amountPaise: Number(r.amount_paise), keyId };
}

/** Checkout success callback from the browser. Verified and recorded; it does not mark anything paid. */
export async function recordCheckoutCallback(p: {
  providerOrderId: string;
  providerPaymentId: string;
  signature: string;
}): Promise<{ ok: boolean; error?: string }> {
  const provider = adapters().payments;
  if (!provider.verifyPaymentSignature(p)) {
    logger.warn('payments.callback_bad_signature', { provider: provider.name });
    return { ok: false, error: 'signature' };
  }
  const { data, error } = await serviceClient().rpc('payment_record_callback', {
    p_provider: provider.name,
    p_provider_order_id: p.providerOrderId,
    p_payment_id: p.providerPaymentId,
  });
  if (error || !(data as { ok: boolean }).ok) return { ok: false, error: 'not_found' };
  return { ok: true };
}

/**
 * Handles one webhook delivery. Invalid signatures are refused before anything is stored, so a
 * forged request cannot occupy a real event id. Returns the HTTP status to answer with.
 */
export async function processWebhook(
  rawBody: string,
  signature: string | null,
  eventIdHeader: string | null,
): Promise<{ status: number; result: string }> {
  const provider = adapters().payments;
  if (!signature || !provider.verifyWebhookSignature(rawBody, signature)) {
    logger.warn('payments.webhook_bad_signature', { provider: provider.name });
    return { status: 400, result: 'invalid_signature' };
  }
  const event = parseProviderEvent(rawBody, eventIdHeader);
  if (!event) return { status: 400, result: 'invalid_body' };
  const { data, error } =
    event.kind === 'refund'
      ? await serviceClient().rpc('payment_process_refund_event', {
          p_provider: provider.name,
          p_event_id: event.eventId,
          p_event_type: event.type,
          p_payload: event.redacted,
          p_refund: event.refund,
        })
      : await serviceClient().rpc('payment_process_event', {
          p_provider: provider.name,
          p_event_id: event.eventId,
          p_event_type: event.type,
          p_payload: event.redacted,
          p_payment: event.payment,
        });
  if (error) {
    // 500 makes the provider retry; the event inbox keeps the retry idempotent.
    logger.error('payments.webhook_failed', { code: error.code, type: event.type });
    return { status: 500, result: 'error' };
  }
  const result = (data as { result: string }).result;
  logger.info('payments.webhook', { provider: provider.name, type: event.type, result });
  return { status: 200, result };
}

export type FakePaymentMode = 'success' | 'success_delayed' | 'deliver' | 'fail' | 'wrong_amount';

/**
 * Development checkout for the fake provider. It behaves like the real flow: a signed checkout
 * callback, then a signed webhook through processWebhook (the same verification path Razorpay
 * deliveries take). `success_delayed` sends only the callback; `deliver` sends the webhook later.
 */
export async function runFakePayment(orderId: string, mode: FakePaymentMode): Promise<{ ok: boolean; error?: string }> {
  const provider = adapters().payments;
  if (!(provider instanceof FakePaymentProvider)) return { ok: false, error: 'provider' };
  const session = await openCheckout(orderId);
  if (!session.ok) return session;
  const db = serviceClient();
  if (mode === 'deliver') {
    const { data } = await db.rpc('payment_order_state', { p_order: orderId });
    const txn = (data as OrderState | null)?.txn;
    const paymentId = txn?.provider_payment_id;
    if (!txn || txn.status !== 'authorized' || !paymentId) return { ok: false, error: 'not_payable' };
    return deliverFake(provider, 'payment.captured', session.providerOrderId, paymentId, session.amountPaise);
  }
  if (mode === 'fail') {
    return deliverFake(provider, 'payment.failed', session.providerOrderId, `fake_pay_${randomUUID()}`, session.amountPaise);
  }
  const checkout = provider.simulateSuccess(session.providerOrderId);
  const cb = await recordCheckoutCallback({
    providerOrderId: session.providerOrderId,
    providerPaymentId: checkout.providerPaymentId,
    signature: checkout.signature,
  });
  if (!cb.ok || mode === 'success_delayed') return cb;
  const amount = mode === 'wrong_amount' ? Math.max(100, session.amountPaise - 100) : session.amountPaise;
  return deliverFake(provider, 'payment.captured', session.providerOrderId, checkout.providerPaymentId, amount);
}

async function deliverFake(
  provider: FakePaymentProvider,
  type: 'payment.captured' | 'payment.failed',
  providerOrderId: string,
  paymentId: string,
  amountPaise: number,
): Promise<{ ok: boolean; error?: string }> {
  const body = fakeWebhookBody({ type, providerOrderId, paymentId, amountPaise });
  const r = await processWebhook(body, provider.signWebhook(body), `evt_fake_${randomUUID().replace(/-/g, '')}`);
  return r.status === 200 ? { ok: true } : { ok: false, error: 'provider' };
}
