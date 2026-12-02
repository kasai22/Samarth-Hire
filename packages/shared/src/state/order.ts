import type { OrderStatus } from '../enums';

/**
 * Order (payment) lifecycle. Mirrors SQL `app.enforce_order_transition`.
 * Only server code (payment verification, webhooks, reconciliation, refunds) moves orders.
 */
export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  created: ['pending', 'failed', 'cancelled', 'expired', 'paid'],
  pending: ['paid', 'failed', 'cancelled', 'expired'],
  // A capture can arrive after we marked an order failed/cancelled/expired (late payment, D-52):
  // money moved, so the order becomes paid and is flagged for review if it cannot be fulfilled.
  failed: ['paid', 'pending'],
  cancelled: ['paid'],
  expired: ['paid'],
  paid: ['refund_pending', 'refunded', 'partially_refunded'],
  refund_pending: ['refunded', 'partially_refunded', 'paid'],
  partially_refunded: ['refund_pending', 'refunded'],
  refunded: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

/** Statuses after which no further payment attempt should be made against the order. */
export function isOrderSettled(status: OrderStatus): boolean {
  return (
    status === 'paid' ||
    status === 'refunded' ||
    status === 'partially_refunded' ||
    status === 'refund_pending'
  );
}
