import 'server-only';
// Payment reconciliation (D-114), run by the scheduler. Nothing here decides an outcome on its own:
// what the gateway reports goes through the same idempotent database entry points as a webhook,
// which re-check amounts and states. Event ids are derived from the gateway object, so running the
// job twice records nothing twice.
import type { PaymentProvider } from './adapters/payments';

export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

export interface ReconcileResult {
  checked: number;
  updated: number;
  skipped: number;
  errors: number;
}

interface PaymentCandidate {
  order_id: string;
  provider: string;
  provider_order_id: string;
}
interface RefundCandidate {
  refund_id: string;
  provider: string;
  provider_refund_id: string;
  provider_payment_id: string;
}

const empty = (): ReconcileResult => ({ checked: 0, updated: 0, skipped: 0, errors: 0 });

/** Orders flagged webhook_delayed: feed any capture the gateway holds through payment_process_event. */
export async function reconcilePayments(db: RpcClient, provider: PaymentProvider, limit = 20): Promise<ReconcileResult> {
  const out = empty();
  const { data, error } = await db.rpc('payment_reconciliation_candidates', { p_limit: limit });
  if (error) throw new Error(`payment_reconciliation_candidates:${error.code ?? 'error'}`);
  for (const c of (data ?? []) as PaymentCandidate[]) {
    out.checked++;
    if (c.provider !== provider.name) {
      out.skipped++;
      continue;
    }
    try {
      const captured = (await provider.fetchOrderPayments(c.provider_order_id)).filter((p) => p.status === 'captured');
      if (captured.length === 0) {
        out.skipped++;
        continue;
      }
      for (const p of captured) {
        const r = await db.rpc('payment_process_event', {
          p_provider: provider.name,
          p_event_id: `reconcile:${p.id}`,
          p_event_type: 'payment.captured',
          p_payload: { event: 'payment.captured', source: 'reconciliation', payment: p },
          p_payment: p,
        });
        if (r.error) out.errors++;
        else out.updated++;
      }
    } catch {
      out.errors++;
    }
  }
  return out;
}

/** Refunds the gateway accepted but never confirmed: record the gateway's final answer. */
export async function reconcileRefunds(db: RpcClient, provider: PaymentProvider, minAgeMinutes = 15): Promise<ReconcileResult> {
  const out = empty();
  const { data, error } = await db.rpc('payment_pending_refunds', { p_min_age_minutes: minAgeMinutes, p_limit: 20 });
  if (error) throw new Error(`payment_pending_refunds:${error.code ?? 'error'}`);
  for (const c of (data ?? []) as RefundCandidate[]) {
    out.checked++;
    if (c.provider !== provider.name) {
      out.skipped++;
      continue;
    }
    try {
      const g = await provider.fetchRefund(c.provider_payment_id, c.provider_refund_id);
      if (!g || g.status === 'pending') {
        out.skipped++;
        continue;
      }
      const refund = { id: g.id, amount: g.amount, status: g.status, samarth_refund_id: c.refund_id, payment_id: c.provider_payment_id };
      const r = await db.rpc('payment_process_refund_event', {
        p_provider: provider.name,
        p_event_id: `reconcile:${g.id}:${g.status}`,
        p_event_type: `refund.${g.status}`,
        p_payload: { event: `refund.${g.status}`, source: 'reconciliation', refund },
        p_refund: refund,
      });
      if (r.error) out.errors++;
      else out.updated++;
    } catch {
      out.errors++;
    }
  }
  return out;
}
