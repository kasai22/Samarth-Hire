import 'server-only';
// Server steps that follow an admin RPC: the gateway refund (D-81) and the storage + sign-in part of
// a controlled erasure (D-113). Both run only after the database approved the action for the
// signed-in Admin at aal2; the service role is used for exactly the step the database cannot do.
import { adapters } from './adapters';
import { logger } from './logger';
import { serviceClient } from './supabase';

export interface GatewayRefund {
  refund_id: string;
  provider: 'fake' | 'razorpay';
  provider_payment_id: string | null;
  amount_paise: number;
}

/**
 * Sends an approved refund to the gateway and records the answer. Returns false when the gateway
 * refused or could not be reached (the refund is then 'failed' and can be retried by the Admin).
 */
export async function sendRefundToGateway(g: GatewayRefund): Promise<boolean> {
  const db = serviceClient();
  const provider = adapters().payments;
  let status: 'processed' | 'pending' | 'failed' = 'failed';
  let providerRefundId: string | null = null;
  let error: string | null = null;
  if (provider.name !== g.provider || !g.provider_payment_id) {
    error = provider.name !== g.provider ? 'provider_unavailable' : 'no_payment_id';
  } else {
    try {
      const r = await provider.refund({
        refundId: g.refund_id,
        providerPaymentId: g.provider_payment_id,
        amountPaise: Number(g.amount_paise),
      });
      status = r.status;
      providerRefundId = r.providerRefundId || null;
      error = r.error ?? null;
    } catch (e) {
      error = 'gateway_unreachable';
      logger.error('refund.gateway_error', { refund: g.refund_id, error: e });
    }
  }
  const { data, error: rpcError } = await db.rpc('payment_refund_result', {
    p_refund: g.refund_id,
    p_status: status,
    p_provider_refund_id: providerRefundId,
    p_error: error,
  });
  if (rpcError || !(data as { ok?: boolean } | null)?.ok) {
    logger.error('refund.record_failed', { refund: g.refund_id, code: rpcError?.code });
    return false;
  }
  logger.info('refund.gateway', { refund: g.refund_id, provider: g.provider, status });
  return status !== 'failed';
}

/**
 * Removes the candidate's CV objects and soft-deletes the Supabase Auth user (Supabase hashes the
 * phone/email and blocks sign-in, freeing the number for a new account). Returns how many objects
 * were removed, or an error code.
 */
export async function eraseStorageAndSignIn(
  userId: string,
  paths: string[],
): Promise<{ ok: true; removed: number } | { ok: false; error: 'storage_failed' | 'unavailable' }> {
  const db = serviceClient();
  let removed = 0;
  if (paths.length) {
    const { data, error } = await db.storage.from('candidate-files').remove(paths);
    if (error) {
      logger.error('erasure.storage_failed', { code: error.name });
      return { ok: false, error: 'storage_failed' };
    }
    removed = data?.length ?? 0;
  }
  const { error } = await db.auth.admin.deleteUser(userId, true);
  if (error) {
    logger.error('erasure.auth_failed', { status: error.status });
    return { ok: false, error: 'unavailable' };
  }
  return { ok: true, removed };
}
