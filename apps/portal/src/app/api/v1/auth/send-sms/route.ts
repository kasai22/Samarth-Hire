// Supabase Auth "Send SMS" HTTP hook: Supabase generates the OTP and posts it here; this route sends
// it through the DLT-registered OTP template (SMS_PROVIDER=msg91). Off unless the provider and the
// hook secret are configured: local and development projects keep the database hook that refuses
// to send (sms_disabled_hook) and use test numbers. The OTP is never logged or stored.
import { parseServerEnv } from '@/lib/env';
import { verifyStandardWebhook } from '@/lib/standard-webhooks';
import { adapters } from '@/server/adapters';
import { recordDelivery } from '@/server/deliveries';
import { logger } from '@/server/logger';

export const dynamic = 'force-dynamic';

const hookError = (status: number, message: string) =>
  Response.json({ error: { http_code: status, message } }, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request: Request): Promise<Response> {
  const env = parseServerEnv(process.env);
  const sms = adapters().sms;
  if (sms.name !== 'msg91' || !env.SEND_SMS_HOOK_SECRET) return hookError(503, 'SMS sending is not configured');
  const body = await request.text();
  if (body.length > 10_000) return hookError(413, 'Payload too large');
  const ok = verifyStandardWebhook(
    env.SEND_SMS_HOOK_SECRET,
    {
      id: request.headers.get('webhook-id'),
      timestamp: request.headers.get('webhook-timestamp'),
      signature: request.headers.get('webhook-signature'),
    },
    body,
  );
  if (!ok) {
    logger.warn('auth.send_sms_bad_signature');
    return hookError(401, 'Invalid signature');
  }
  let phone: unknown;
  let otp: unknown;
  try {
    const payload = JSON.parse(body) as { user?: { phone?: unknown }; sms?: { otp?: unknown } };
    phone = payload.user?.phone;
    otp = payload.sms?.otp;
  } catch {
    return hookError(400, 'Invalid payload');
  }
  if (typeof phone !== 'string' || typeof otp !== 'string' || !/^\d{4,10}$/.test(otp)) return hookError(400, 'Invalid payload');
  try {
    const sent = await sms.send({ to: phone, template: 'otp', params: { otp } });
    await recordDelivery({ channel: 'sms', template: 'otp', provider: sms.name, to: phone, status: 'sent', providerMessageId: sent.id });
    return Response.json({}, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    const code = (e as Error).message.split(':')[0] ?? 'sms_failed';
    await recordDelivery({ channel: 'sms', template: 'otp', provider: sms.name, to: phone, status: 'failed', error: code });
    logger.warn('auth.send_sms_failed', { code });
    return hookError(code === 'sms_invalid_number' ? 400 : 502, code === 'sms_invalid_number' ? 'Unsupported phone number' : 'SMS could not be sent');
  }
}
