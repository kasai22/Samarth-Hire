import 'server-only';
// Candidate sign-in through the MSG91 OTP widget (D-119; migration 20261211000100_msg91_otp_bridge).
//
// 1. The app verifies the code with MSG91 and gets an access token.
// 2. ARM: this server checks the token with MSG91 (verifyAccessToken, server-side authkey) and
//    requires MSG91's answer to name the same number. Only then is a bridge armed for that number.
// 3. The app asks Supabase Auth for a phone OTP. The Send SMS hook CAPTURES it into the bridge
//    instead of sending an SMS.
// 4. CLAIM: the app presents the same access token and receives that OTP once, then signs in with
//    Supabase as usual. Supabase issues the session; nothing here creates one.
//
// The authkey, access token and OTP are never logged. Tokens are stored only as SHA-256 hashes.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { indianMobile } from './adapters/sms';
import type { Logger } from './logger';
import type { RpcClient } from './reconcile';

export const MSG91_VERIFY_ACCESS_TOKEN_URL = 'https://control.msg91.com/api/v5/widget/verifyAccessToken';

export type WidgetTokenCheck = 'verified' | 'rejected' | 'unconfirmed' | 'unavailable';

export interface BridgeResponse {
  status: number;
  body: Record<string, unknown>;
}

const input = z.object({
  phone: z.string().max(20),
  accessToken: z.string().min(16).max(4096),
});

export const tokenHash = (token: string): string => createHash('sha256').update(token).digest('hex');

/**
 * Indian mobile numbers named anywhere MSG91 may put the verified identifier. MSG91 documents only
 * that the response "returns the identifier details", so known places are searched and anything
 * else counts as not confirmed.
 */
export function verifiedNumbers(body: unknown): string[] {
  if (!body || typeof body !== 'object') return [];
  const b = body as Record<string, unknown>;
  const data = b.data && typeof b.data === 'object' ? (b.data as Record<string, unknown>) : {};
  const candidates = [b.message, b.identifier, b.mobile, data.identifier, data.mobile, data.message];
  return candidates
    .filter((v): v is string | number => typeof v === 'string' || typeof v === 'number')
    .map((v) => indianMobile(String(v)))
    .filter((v): v is string => v !== null);
}

/** Server-side check of a widget access token. Verified only when MSG91 confirms this number. */
export async function checkWidgetToken(o: {
  authKey: string;
  accessToken: string;
  phone: string;
  log: Logger;
  fetchImpl?: typeof fetch;
}): Promise<WidgetTokenCheck> {
  let res: Response;
  let body: unknown;
  try {
    res = await (o.fetchImpl ?? fetch)(MSG91_VERIFY_ACCESS_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ authkey: o.authKey, 'access-token': o.accessToken }),
      signal: AbortSignal.timeout(10_000),
    });
    body = await res.json();
  } catch {
    o.log.warn('otp_bridge.verify_unavailable');
    return 'unavailable';
  }
  if (res.status >= 500) {
    o.log.warn('otp_bridge.verify_unavailable', { status: res.status });
    return 'unavailable';
  }
  const type = (body as { type?: unknown } | null)?.type;
  if (!res.ok || type !== 'success') {
    o.log.info('otp_bridge.token_rejected', { status: res.status });
    return 'rejected';
  }
  const numbers = verifiedNumbers(body);
  if (numbers.includes(o.phone)) return 'verified';
  if (numbers.length > 0) {
    o.log.warn('otp_bridge.number_mismatch');
    return 'rejected';
  }
  // Field names only, never values: enough to adapt verifiedNumbers if MSG91 changes its answer.
  o.log.warn('otp_bridge.number_unconfirmed', { keys: Object.keys(body as object).sort().join(',') });
  return 'unconfirmed';
}

const fail = (status: number, error: string): BridgeResponse => ({ status, body: { error } });

function parse(raw: unknown): { phone: string; accessToken: string } | null {
  const r = input.safeParse(raw);
  if (!r.success) return null;
  const phone = indianMobile(r.data.phone);
  return phone ? { phone, accessToken: r.data.accessToken } : null;
}

/** Step 2: check the token with MSG91 and arm the bridge for the number it confirms. */
export async function armBridge(
  deps: { authKey: string; db: RpcClient; log: Logger; fetchImpl?: typeof fetch },
  raw: unknown,
): Promise<BridgeResponse> {
  const req = parse(raw);
  if (!req) return fail(400, 'invalid_request');
  const check = await checkWidgetToken({ ...deps, ...req });
  if (check === 'rejected') return fail(401, 'token_invalid');
  if (check === 'unconfirmed') return fail(502, 'verify_unconfirmed');
  if (check === 'unavailable') return fail(502, 'provider_unavailable');
  const { data, error } = await deps.db.rpc('otp_bridge_arm', {
    p_phone: req.phone,
    p_token_hash: tokenHash(req.accessToken),
  });
  if (error) {
    deps.log.warn('otp_bridge.arm_failed', { code: error.code });
    return fail(500, 'unknown');
  }
  if (data === 'token_used') return fail(409, 'token_used');
  deps.log.info('otp_bridge.armed');
  return { status: 200, body: { ok: true } };
}

/** Step 4: hand the captured Supabase OTP to the holder of the armed token, once. */
export async function claimBridge(deps: { db: RpcClient; log: Logger }, raw: unknown): Promise<BridgeResponse> {
  const req = parse(raw);
  if (!req) return fail(400, 'invalid_request');
  const { data, error } = await deps.db.rpc('otp_bridge_claim', {
    p_phone: req.phone,
    p_token_hash: tokenHash(req.accessToken),
  });
  if (error) {
    deps.log.warn('otp_bridge.claim_failed', { code: error.code });
    return fail(500, 'unknown');
  }
  if (typeof data !== 'string') return fail(404, 'not_ready');
  deps.log.info('otp_bridge.claimed');
  return { status: 200, body: { otp: data } };
}

/** Step 3, from the Send SMS hook: true when the OTP was kept for a bridge and must not be sent. */
export async function captureBridgeOtp(db: RpcClient | null, phone: string, otp: string, log: Logger): Promise<boolean> {
  if (!db) return false;
  try {
    const { data, error } = await db.rpc('otp_bridge_capture', { p_phone: phone, p_otp: otp });
    if (error) {
      log.warn('otp_bridge.capture_failed', { code: error.code });
      return false;
    }
    return data === true;
  } catch {
    log.warn('otp_bridge.capture_failed');
    return false;
  }
}
