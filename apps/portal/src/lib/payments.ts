// Payment helpers (pure, unit-tested): webhook parsing and redaction, checkout baskets, labels.
// Signature checks live in the provider adapters; amounts are always computed by the database.
import { createHash } from 'node:crypto';
import type { OrderStatus } from '@samarth/shared';

/** Payment fields the database needs from a provider event (nothing personal: no email, phone, VPA or card). */
export interface ProviderPayment {
  id: string | null;
  order_id: string | null;
  amount: number | null;
  currency: string | null;
  status: string | null;
  method: string | null;
  error_code: string | null;
  error_reason: string | null;
}

export interface ParsedEvent {
  eventId: string;
  type: string;
  payment: ProviderPayment;
  /** What is stored in payment_events (no personal data). */
  redacted: Record<string, unknown>;
}

const str = (v: unknown, max = 100): string | null => (typeof v === 'string' && v ? v.slice(0, max) : null);

/**
 * Reads a Razorpay-format webhook body (the fake provider sends the same shape). Returns null for
 * anything that is not a JSON event. The event id comes from the `x-razorpay-event-id` header, or
 * a hash of the body, so redelivery of the same event is recognised.
 */
export function parseProviderEvent(rawBody: string, eventIdHeader: string | null): ParsedEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const b = body as { event?: unknown; created_at?: unknown; payload?: { payment?: { entity?: Record<string, unknown> } } };
  const type = str(b.event, 60);
  if (!type) return null;
  const e = b.payload?.payment?.entity ?? {};
  const payment: ProviderPayment = {
    id: str(e.id),
    order_id: str(e.order_id),
    amount: typeof e.amount === 'number' && Number.isInteger(e.amount) ? e.amount : null,
    currency: str(e.currency, 3),
    status: str(e.status, 30),
    method: str(e.method, 30),
    error_code: str(e.error_code),
    error_reason: str(e.error_reason) ?? str(e.error_description, 200),
  };
  const header = eventIdHeader && /^[A-Za-z0-9_-]{1,100}$/.test(eventIdHeader) ? eventIdHeader : null;
  return {
    eventId: header ?? `sha256_${createHash('sha256').update(rawBody).digest('hex')}`,
    type,
    payment,
    redacted: { event: type, created_at: typeof b.created_at === 'number' ? b.created_at : null, payment },
  };
}

/** A webhook body in Razorpay's format, for the fake provider (dev checkout and tests). */
export function fakeWebhookBody(p: {
  type: 'payment.captured' | 'payment.failed' | 'order.paid';
  providerOrderId: string;
  paymentId: string;
  amountPaise: number;
}): string {
  const failed = p.type === 'payment.failed';
  return JSON.stringify({
    entity: 'event',
    event: p.type,
    contains: ['payment'],
    created_at: Math.floor(Date.now() / 1000),
    payload: {
      payment: {
        entity: {
          id: p.paymentId,
          entity: 'payment',
          order_id: p.providerOrderId,
          amount: p.amountPaise,
          currency: 'INR',
          status: failed ? 'failed' : 'captured',
          method: 'upi',
          error_code: failed ? 'BAD_REQUEST_ERROR' : null,
          error_reason: failed ? 'payment_failed' : null,
        },
      },
    },
  });
}

/** Checkout basket from the form: a plan (package code) and an optional featured add-on code. */
export function checkoutLines(plan: string, featured: string | null): { code: string; quantity: number }[] {
  const lines = [{ code: plan, quantity: 1 }];
  if (featured) lines.push({ code: featured, quantity: 1 });
  return lines;
}

const CODE = /^[a-z0-9_]{1,40}$/;
export const isPackageCode = (v: string): boolean => CODE.test(v);

export const ORDER_STATUS_BADGE: Record<OrderStatus, 'pending' | 'active' | 'rejected' | 'expired' | 'hidden'> = {
  created: 'pending',
  pending: 'pending',
  paid: 'active',
  failed: 'rejected',
  cancelled: 'expired',
  expired: 'expired',
  refund_pending: 'hidden',
  refunded: 'hidden',
  partially_refunded: 'hidden',
};

const CHECKOUT_ERRORS: Record<string, string> = {
  not_found: 'employer.jobs.errors.notFound',
  invalid_state: 'billing.errors.invalidState',
  not_ready: 'billing.errors.notReady',
  open_order: 'billing.errors.openOrder',
  invalid_combination: 'billing.errors.invalidCombination',
  not_purchasable: 'billing.errors.notPurchasable',
  unknown_package: 'billing.errors.notPurchasable',
  invalid_quantity: 'billing.errors.invalidCombination',
  featured_too_short: 'billing.errors.featuredTooShort',
  repost_requires_duplicate: 'billing.errors.repostRequiresDuplicate',
  already_featured: 'billing.errors.alreadyFeatured',
  already_published: 'billing.errors.alreadyPublished',
  no_credits: 'billing.errors.noCredits',
  payment_in_progress: 'billing.errors.paymentInProgress',
  not_payable: 'billing.errors.notPayable',
  expired: 'billing.errors.orderExpired',
  amount_mismatch: 'billing.errors.paymentFailed',
  signature: 'billing.errors.signature',
  provider: 'billing.errors.provider',
  forbidden: 'employer.errors.forbidden',
};

export const checkoutErrorKey = (code?: string): string => (code && CHECKOUT_ERRORS[code]) || 'errors.unknown';
