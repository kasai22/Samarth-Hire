import 'server-only';
// Outbound delivery log (message_deliveries). Best effort: a logging failure never blocks a send.
// The recipient is stored only as an HMAC keyed with the server secret, never as an address/number.
import { createHmac } from 'node:crypto';
import { parseServerEnv } from '@/lib/env';
import { logger } from './logger';
import { serviceClient } from './supabase';

export interface DeliveryRecord {
  channel: 'email' | 'sms';
  template: string;
  provider: string;
  to: string;
  status: 'sent' | 'failed' | 'not_configured';
  providerMessageId?: string;
  error?: string;
}

export function recipientHash(to: string, key: string): string {
  return createHmac('sha256', key).update(to.trim().toLowerCase()).digest('hex');
}

export async function recordDelivery(r: DeliveryRecord): Promise<void> {
  try {
    const key = parseServerEnv(process.env).SUPABASE_SERVICE_ROLE_KEY;
    if (!key) return;
    const { error } = await serviceClient().rpc('record_message_delivery', {
      p_channel: r.channel,
      p_template: r.template,
      p_provider: r.provider,
      p_recipient_hash: recipientHash(r.to, key),
      p_status: r.status,
      p_provider_message_id: r.providerMessageId ?? null,
      p_error: r.error ?? null,
    });
    if (error) logger.warn('delivery.record_failed', { code: error.code });
  } catch (e) {
    logger.warn('delivery.record_failed', { error: e });
  }
}
