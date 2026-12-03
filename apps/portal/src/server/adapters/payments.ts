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
}

/**
 * Razorpay TEST-mode provider. Signature verification is complete; creating orders against the
 * Razorpay test API is implemented in slice S6, when test keys are available.
 */
export class RazorpayTestProvider implements PaymentProvider {
  readonly name = 'razorpay' as const;
  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly webhookSecret: string,
  ) {
    if (!keyId.startsWith('rzp_test_')) {
      throw new Error('Only Razorpay TEST keys are allowed in the MVP build');
    }
  }

  async createOrder(): Promise<ProviderOrder> {
    throw new Error('Razorpay test-mode order creation is implemented in slice S6');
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
}
