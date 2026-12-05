import 'server-only';
// Payment provider boundary (ARCHITECTURE §6). Only two implementations exist in the MVP codebase:
// the in-process FAKE provider (default) and Razorpay TEST mode. There is no live-mode code path,
// and env validation refuses any key that is not `rzp_test_…`.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export interface CreateProviderOrderInput {
  orderId: string; // our orders.id, used as the provider receipt
  amountPaise: number;
  currency: 'INR';
}

export interface ProviderOrder {
  provider: 'fake' | 'razorpay';
  providerOrderId: string;
  amountPaise: number;
  currency: 'INR';
}

export interface PaymentProvider {
  readonly name: 'fake' | 'razorpay';
  createOrder(input: CreateProviderOrderInput): Promise<ProviderOrder>;
  /** Checkout callback signature: HMAC-SHA256(`${orderId}|${paymentId}`, keySecret). */
  verifyPaymentSignature(p: {
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
  }): boolean;
  /** Webhook signature: HMAC-SHA256(rawBody, webhookSecret). Must use the raw request body. */
  verifyWebhookSignature(rawBody: string, signature: string): boolean;
  /**
   * Asks the gateway to refund part or all of a captured payment (D-81). Only ever called after an
   * Admin approved the refund at aal2; the outcome is recorded by payment_refund_result.
   */
  refund(input: RefundInput): Promise<ProviderRefund>;
  /** Reconciliation: the payments the gateway holds for one of our provider orders. */
  fetchOrderPayments(providerOrderId: string): Promise<GatewayPayment[]>;
  /** Reconciliation: the gateway's current state of a refund, or null when it does not know it. */
  fetchRefund(providerPaymentId: string, providerRefundId: string): Promise<GatewayRefund | null>;
}

/** A payment as the gateway reports it (no personal fields: no email, phone, VPA or card). */
export interface GatewayPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  method: string | null;
  error_code: string | null;
  error_reason: string | null;
}

export interface GatewayRefund {
  id: string;
  amount: number;
  status: 'pending' | 'processed' | 'failed';
}

export interface RefundInput {
  refundId: string; // our refunds.id (sent as the gateway receipt / note for reconciliation)
  providerPaymentId: string;
  amountPaise: number;
}

export interface ProviderRefund {
  providerRefundId: string;
  /** processed = money returned; pending = accepted, final result arrives by webhook; failed = refused. */
  status: 'processed' | 'pending' | 'failed';
  error?: string;
}

export function hmacSha256Hex(secret: string, payload: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/** Constant-time comparison of two hex signatures. */
export function signaturesMatch(expectedHex: string, actualHex: string): boolean {
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(actualHex, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Fake provider for development and tests. It signs exactly like Razorpay, so the same
 * verification and webhook paths are exercised without any real payment system.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'fake' as const;
  constructor(
    private readonly keySecret = 'fake-key-secret',
    private readonly webhookSecret = 'fake-webhook-secret',
  ) {}

  async createOrder(input: CreateProviderOrderInput): Promise<ProviderOrder> {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new Error('amount must be a positive integer number of paise');
    }
    return {
      provider: 'fake',
      providerOrderId: `fake_order_${randomUUID()}`,
      amountPaise: input.amountPaise,
      currency: input.currency,
    };
  }

  /** Simulates a successful checkout: returns what the checkout callback would post back. */
  simulateSuccess(providerOrderId: string): { providerPaymentId: string; signature: string } {
    const providerPaymentId = `fake_pay_${randomUUID()}`;
    return {
      providerPaymentId,
      signature: hmacSha256Hex(this.keySecret, `${providerOrderId}|${providerPaymentId}`),
    };
  }

  /** Signs a webhook body the way the provider would (for tests and the dev webhook simulator). */
  signWebhook(rawBody: string): string {
    return hmacSha256Hex(this.webhookSecret, rawBody);
  }

  verifyPaymentSignature(p: {
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
  }) {
    return signaturesMatch(
      hmacSha256Hex(this.keySecret, `${p.providerOrderId}|${p.providerPaymentId}`),
      p.signature,
    );
  }

  verifyWebhookSignature(rawBody: string, signature: string) {
    return signaturesMatch(hmacSha256Hex(this.webhookSecret, rawBody), signature);
  }

  /** Simulated refund: no money moves. Labelled "fake" everywhere it is shown (D-81). */
  async refund(input: RefundInput): Promise<ProviderRefund> {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      return { providerRefundId: '', status: 'failed', error: 'invalid_amount' };
    }
    return { providerRefundId: `fake_rfnd_${randomUUID()}`, status: 'processed' };
  }

  /** The fake gateway keeps no records: reconciliation finds nothing and changes nothing. */
  async fetchOrderPayments(): Promise<GatewayPayment[]> {
    return [];
  }

  async fetchRefund(): Promise<GatewayRefund | null> {
    return null;
  }
}

/**
 * Razorpay TEST-mode provider. Orders are created through the Razorpay Orders API with test keys
 * only: a key that is not `rzp_test_…` is refused here and by env validation, so no live-mode
 * request can be made by this codebase.
 */
export class RazorpayTestProvider implements PaymentProvider {
  readonly name = 'razorpay' as const;
  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    if (!/^rzp_test_[A-Za-z0-9]+$/.test(keyId)) {
      throw new Error('Only Razorpay TEST keys are allowed in the MVP build');
    }
  }

  /** The key id is public by design (Razorpay Checkout needs it in the browser); the secret never leaves the server. */
  get publicKeyId(): string {
    return this.keyId;
  }

  async createOrder(input: CreateProviderOrderInput): Promise<ProviderOrder> {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise < 100) {
      throw new Error('amount must be at least 100 paise');
    }
    const res = await this.fetchImpl('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`,
      },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.orderId,
        notes: { samarth_order_id: input.orderId },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`razorpay_order_failed:${res.status}`);
    const body = (await res.json()) as { id?: unknown; amount?: unknown; currency?: unknown };
    if (typeof body.id !== 'string' || body.amount !== input.amountPaise || body.currency !== input.currency) {
      throw new Error('razorpay_order_mismatch');
    }
    return { provider: 'razorpay', providerOrderId: body.id, amountPaise: input.amountPaise, currency: input.currency };
  }

  verifyPaymentSignature(p: {
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
  }) {
    return signaturesMatch(
      hmacSha256Hex(this.keySecret, `${p.providerOrderId}|${p.providerPaymentId}`),
      p.signature,
    );
  }

  verifyWebhookSignature(rawBody: string, signature: string) {
    return signaturesMatch(hmacSha256Hex(this.webhookSecret, rawBody), signature);
  }

  /** Razorpay Refunds API (test keys only here). A pending refund is finished by the refund webhook. */
  async refund(input: RefundInput): Promise<ProviderRefund> {
    const res = await this.fetchImpl(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(input.providerPaymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`,
        },
        body: JSON.stringify({
          amount: input.amountPaise,
          speed: 'normal',
          receipt: input.refundId,
          notes: { samarth_refund_id: input.refundId },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const body = (await res.json().catch(() => ({}))) as {
      id?: unknown;
      status?: unknown;
      error?: { code?: unknown };
    };
    if (!res.ok || typeof body.id !== 'string') {
      const code = typeof body.error?.code === 'string' ? body.error.code : `http_${res.status}`;
      return { providerRefundId: '', status: 'failed', error: code.slice(0, 100) };
    }
    const status = body.status === 'processed' ? 'processed' : body.status === 'failed' ? 'failed' : 'pending';
    return { providerRefundId: body.id, status };
  }

  private async get(path: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await this.fetchImpl(`https://api.razorpay.com/v1${path}`, {
      headers: { authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}` },
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, body };
  }

  async fetchOrderPayments(providerOrderId: string): Promise<GatewayPayment[]> {
    const { status, body } = await this.get(`/orders/${encodeURIComponent(providerOrderId)}/payments`);
    if (status !== 200) throw new Error(`razorpay_fetch_payments_failed:${status}`);
    const items = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
    const s = (v: unknown, max = 100) => (typeof v === 'string' && v ? v.slice(0, max) : null);
    return items.flatMap((p) => {
      const id = s(p.id);
      const orderId = s(p.order_id);
      if (!id || orderId !== providerOrderId || typeof p.amount !== 'number') return [];
      return [
        {
          id,
          order_id: orderId,
          amount: p.amount,
          currency: s(p.currency, 3) ?? '',
          status: s(p.status, 30) ?? '',
          method: s(p.method, 30),
          error_code: s(p.error_code),
          error_reason: s(p.error_reason) ?? s(p.error_description, 200),
        },
      ];
    });
  }

  async fetchRefund(providerPaymentId: string, providerRefundId: string): Promise<GatewayRefund | null> {
    const { status, body } = await this.get(
      `/payments/${encodeURIComponent(providerPaymentId)}/refunds/${encodeURIComponent(providerRefundId)}`,
    );
    if (status === 404) return null;
    if (status !== 200) throw new Error(`razorpay_fetch_refund_failed:${status}`);
    if (body.id !== providerRefundId || typeof body.amount !== 'number') return null;
    const st = body.status === 'processed' ? 'processed' : body.status === 'failed' ? 'failed' : 'pending';
    return { id: providerRefundId, amount: body.amount, status: st };
  }
}
