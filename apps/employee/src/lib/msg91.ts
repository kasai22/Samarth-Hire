// Candidate sign-in through the MSG91 OTP widget (D-119), custom UI: our own phone and code screens
// call the SDK's OTPWidget. MSG91 sends and checks the code; the portal then checks MSG91's access
// token on the server and bridges the sign-in into a normal Supabase session (lib/api.ts).
//
// The SDK is loaded only when MSG91 is configured, so builds without it never touch MSG91. Only its
// JavaScript API is used; its native code is not linked (react-native.config.js).
// Response shapes (from the SDK's own default widget): sendOTP → { type, message: reqId } or, when
// MSG91 verified the number without a code, { type, 'access-token' }; verifyOTP → { type, message:
// access token }; errors → { type: 'error', message, code }.
import type { Msg91Config } from './env';

type Enabled = Extract<Msg91Config, { enabled: true }>;

interface Reply {
  type?: unknown;
  status?: unknown;
  message?: unknown;
  code?: unknown;
  'access-token'?: unknown;
  data?: { otpLength?: unknown; retryTime?: unknown };
}

interface Widget {
  initializeWidget(widgetId: string, tokenAuth: string): Promise<void>;
  sendOTP(body: { identifier: string }): Promise<Reply | undefined>;
  retryOTP(body: { reqId: string; retryChannel: number }): Promise<Reply | undefined>;
  verifyOTP(body: { reqId: string; otp: string }): Promise<Reply | undefined>;
  getWidgetProcess(): Promise<Reply | undefined>;
}

/** A failure with one of the app's error codes (errors.* in the catalogs). */
export class Msg91Error extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'Msg91Error';
  }
}

/** Retry channel for "Resend OTP": SMS. (4 voice, 12 WhatsApp, 3 email.) */
export const RETRY_CHANNEL_SMS = 11;

let widget: Promise<Widget> | null = null;
function load(cfg: Enabled): Promise<Widget> {
  widget ??= (async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when MSG91 is configured
    const m = require('@msg91comm/sendotp-react-native') as typeof import('@msg91comm/sendotp-react-native');
    const w: Widget = m.OTPWidget;
    await w.initializeWidget(cfg.widgetId, cfg.tokenAuth);
    return w;
  })();
  widget.catch(() => {
    widget = null; // a failed load is retried next time
  });
  return widget;
}

/** "+919876543210" → "919876543210": MSG91 identifiers carry the country code without "+". */
export const identifier = (e164: string): string => e164.replace(/\D/g, '');

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Maps an MSG91 error reply (or a thrown error) to an app error code. */
export function errorCode(reply: Reply | undefined, step: 'send' | 'resend' | 'verify'): string {
  const msg = text(reply?.message).toLowerCase();
  if (/network|fetch|timed? ?out|abort/.test(msg)) return 'network';
  if (/expire/.test(msg)) return 'otp_expired';
  if (Number(reply?.code) === 704 || /limit|exceed|too many|attempt|blocked/.test(msg)) {
    return step === 'verify' ? 'otp_attempts' : 'rate_limited';
  }
  if (step === 'verify' && /otp|code/.test(msg) && /invalid|incorrect|wrong|match/.test(msg)) {
    return 'otp_invalid';
  }
  if (/mobile integration|web only|widget/.test(msg)) return 'not_configured';
  return step === 'verify' ? 'unknown' : 'sms_failed';
}

async function call(
  cfg: Enabled,
  step: 'send' | 'resend' | 'verify',
  fn: (w: Widget) => Promise<Reply | undefined>,
): Promise<Reply> {
  let reply: Reply | undefined;
  try {
    reply = await fn(await load(cfg));
  } catch (e) {
    throw new Msg91Error(errorCode({ message: (e as Error).message }, step), (e as Error).message);
  }
  if (reply?.type !== 'success') throw new Msg91Error(errorCode(reply, step), text(reply?.message));
  return reply;
}

export interface WidgetSettings {
  /** Digits in the code (MSG91 › OTP › Widget settings). */
  length: number;
  /** Seconds before "Resend OTP" is offered. */
  resendSeconds: number;
}

let settings: Promise<WidgetSettings> | null = null;
/** The widget's code length and resend time; MSG91's own defaults if they cannot be read. */
export function widgetSettings(cfg: Enabled): Promise<WidgetSettings> {
  settings ??= load(cfg)
    .then((w) => w.getWidgetProcess())
    .then((r) => {
      const length = Number(r?.data?.otpLength);
      const resend = Number(r?.data?.retryTime);
      return {
        length: Number.isInteger(length) && length >= 4 && length <= 9 ? length : 4,
        resendSeconds: Number.isInteger(resend) && resend > 0 && resend <= 300 ? resend : 30,
      };
    })
    .catch(() => {
      settings = null; // try again next time
      return { length: 4, resendSeconds: 30 };
    });
  return settings;
}

/** Sends a code. Returns the request id, or an access token when MSG91 verified the number already. */
export async function sendCode(
  cfg: Enabled,
  e164: string,
): Promise<{ reqId: string } | { accessToken: string }> {
  const r = await call(cfg, 'send', (w) => w.sendOTP({ identifier: identifier(e164) }));
  const token = text(r['access-token']);
  if (token) return { accessToken: token };
  const reqId = text(r.message);
  if (!reqId) throw new Msg91Error('sms_failed');
  return { reqId };
}

/** Resends by SMS. Returns the request id to verify against from now on. */
export async function resendCode(cfg: Enabled, reqId: string): Promise<string> {
  const r = await call(cfg, 'resend', (w) => w.retryOTP({ reqId, retryChannel: RETRY_CHANNEL_SMS }));
  const next = text(r.message);
  // MSG91 may answer with a new request id; anything that does not look like one keeps the old id.
  return /^[A-Za-z0-9]{10,}$/.test(next) ? next : reqId;
}

/** Checks the code with MSG91 and returns the access token for the server check. */
export async function verifyCode(cfg: Enabled, reqId: string, otp: string): Promise<string> {
  const r = await call(cfg, 'verify', (w) => w.verifyOTP({ reqId, otp }));
  const token = text(r['access-token']) || text(r.message);
  if (!token) throw new Msg91Error('unknown');
  return token;
}

const BRIDGE_ERRORS: Record<string, string> = {
  not_configured: 'not_configured',
  token_used: 'otp_expired',
};

/** One step of the portal's sign-in bridge (apps/portal/src/server/otp-bridge.ts). */
export async function bridge(
  cfg: Enabled,
  step: 'arm' | 'claim',
  e164: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ otp?: string; notReady?: boolean }> {
  let res: Response;
  try {
    res = await fetchImpl(`${cfg.apiUrl}/api/v1/auth/msg91/${step}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ phone: e164, accessToken }),
    });
  } catch (e) {
    throw new Msg91Error('network', (e as Error).message);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: unknown; otp?: unknown };
  if (res.ok) return { otp: typeof body.otp === 'string' ? body.otp : undefined };
  const error = text(body.error);
  if (step === 'claim' && error === 'not_ready') return { notReady: true };
  if (res.status === 429) throw new Msg91Error('rate_limited');
  throw new Msg91Error(BRIDGE_ERRORS[error] ?? 'unknown', `bridge_${step}:${res.status}:${error}`);
}

/** Test hook: forget the loaded SDK and cached settings. */
export function __resetMsg91ForTests(): void {
  widget = null;
  settings = null;
}
