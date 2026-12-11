// MSG91 widget sign-in bridge (D-119). MSG91 and the database are stubs; nothing leaves the process.
import { describe, expect, it, vi } from 'vitest';
import { parseServerEnv } from '@/lib/env';
import { createLogger } from '@/server/logger';
import {
  armBridge,
  captureBridgeOtp,
  checkWidgetToken,
  claimBridge,
  MSG91_VERIFY_ACCESS_TOKEN_URL,
  tokenHash,
  verifiedNumbers,
} from '@/server/otp-bridge';
import type { RpcClient } from '@/server/reconcile';

const capture = () => {
  const lines: string[] = [];
  return { lines, log: createLogger({}, 'debug', (l) => lines.push(l)) };
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const TOKEN = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.widget-access-token.signature';
const PHONE = '919876543210';

/** An in-memory stand-in for the otp_bridge_* functions. */
function fakeDb(opts: { fail?: boolean } = {}) {
  const rows = new Map<string, { phone: string; otp: string | null; claimed: boolean }>();
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const db: RpcClient = {
    async rpc(fn, args = {}) {
      calls.push({ fn, args });
      if (opts.fail) return { data: null, error: { code: 'XX000' } };
      if (fn === 'otp_bridge_arm') {
        const h = args.p_token_hash as string;
        if (rows.has(h)) return { data: 'token_used', error: null };
        rows.set(h, { phone: args.p_phone as string, otp: null, claimed: false });
        return { data: 'armed', error: null };
      }
      if (fn === 'otp_bridge_capture') {
        const row = [...rows.values()].reverse().find((r) => r.phone === args.p_phone && !r.claimed);
        if (!row) return { data: false, error: null };
        row.otp = args.p_otp as string;
        return { data: true, error: null };
      }
      if (fn === 'otp_bridge_claim') {
        const row = rows.get(args.p_token_hash as string);
        if (!row || row.claimed || row.phone !== args.p_phone || !row.otp) return { data: null, error: null };
        const otp = row.otp;
        row.claimed = true;
        row.otp = null;
        return { data: otp, error: null };
      }
      throw new Error(`unexpected rpc ${fn}`);
    },
  };
  return { db, calls };
}

describe('MSG91 access token check', () => {
  it('finds the verified number wherever MSG91 puts it', () => {
    expect(verifiedNumbers({ type: 'success', message: '919876543210' })).toEqual([PHONE]);
    expect(verifiedNumbers({ type: 'success', data: { identifier: '+91 98765 43210' } })).toEqual([PHONE]);
    expect(verifiedNumbers({ type: 'success', mobile: 919876543210 })).toEqual([PHONE]);
    expect(verifiedNumbers({ type: 'success', message: 'Token verified' })).toEqual([]);
    expect(verifiedNumbers(null)).toEqual([]);
  });

  it('sends the authkey and token to MSG91 and never logs them', async () => {
    const { lines, log } = capture();
    const fetchImpl = vi.fn(async () => json(200, { type: 'success', message: PHONE }));
    expect(await checkWidgetToken({ authKey: 'auth_secret_key', accessToken: TOKEN, phone: PHONE, log, fetchImpl })).toBe('verified');
    const [url, init] = fetchImpl.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe(MSG91_VERIFY_ACCESS_TOKEN_URL);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ authkey: 'auth_secret_key', 'access-token': TOKEN });
    const logged = lines.join('\n');
    expect(logged).not.toContain('auth_secret_key');
    expect(logged).not.toContain(TOKEN);
  });

  it('fails closed unless MSG91 confirms this exact number', async () => {
    const { lines, log } = capture();
    const check = (body: unknown, status = 200) =>
      checkWidgetToken({ authKey: 'k', accessToken: TOKEN, phone: PHONE, log, fetchImpl: async () => json(status, body) });
    expect(await check({ type: 'error', message: 'invalid token', hasError: true })).toBe('rejected');
    expect(await check({ type: 'success', message: PHONE }, 401)).toBe('rejected');
    expect(await check({ type: 'success', message: '919999900001' })).toBe('rejected'); // someone else's number
    expect(await check({ type: 'success', message: 'verified' })).toBe('unconfirmed');
    expect(lines.join('\n')).toContain('message,type'); // field names only
    expect(lines.join('\n')).not.toContain('verified"');
    expect(await check({}, 503)).toBe('unavailable');
    expect(
      await checkWidgetToken({ authKey: 'k', accessToken: TOKEN, phone: PHONE, log, fetchImpl: async () => { throw new Error('offline'); } }),
    ).toBe('unavailable');
  });
});

describe('sign-in bridge', () => {
  const msg91 = (body: unknown) => vi.fn(async () => json(200, body));

  it('arms only a confirmed number, captures its OTP and hands it out once', async () => {
    const { log, lines } = capture();
    const { db, calls } = fakeDb();
    const req = { phone: '+91 98765 43210', accessToken: TOKEN };

    expect(await armBridge({ authKey: 'k', db, log, fetchImpl: msg91({ type: 'success', message: PHONE }) }, req)).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(calls[0]).toEqual({ fn: 'otp_bridge_arm', args: { p_phone: PHONE, p_token_hash: tokenHash(TOKEN) } });
    expect(await claimBridge({ db, log }, req)).toEqual({ status: 404, body: { error: 'not_ready' } });
    expect(await captureBridgeOtp(db, PHONE, '4829', log)).toBe(true);
    expect(await claimBridge({ db, log }, req)).toEqual({ status: 200, body: { otp: '4829' } });
    expect(await claimBridge({ db, log }, req)).toEqual({ status: 404, body: { error: 'not_ready' } });
    expect(await claimBridge({ db, log }, { ...req, accessToken: `${TOKEN}x` })).toEqual({ status: 404, body: { error: 'not_ready' } });
    // The same token cannot arm again.
    expect(await armBridge({ authKey: 'k', db, log, fetchImpl: msg91({ type: 'success', message: PHONE }) }, req)).toEqual({
      status: 409,
      body: { error: 'token_used' },
    });
    expect(lines.join('\n')).not.toContain('4829');
    expect(lines.join('\n')).not.toContain(TOKEN);
  });

  it('refuses bad input, rejected tokens and unconfirmed numbers without arming', async () => {
    const { log } = capture();
    const { db, calls } = fakeDb();
    const ok = msg91({ type: 'success', message: PHONE });
    const arm = (raw: unknown, fetchImpl = ok) => armBridge({ authKey: 'k', db, log, fetchImpl }, raw);
    expect((await arm(undefined)).status).toBe(400);
    expect((await arm({ phone: '+14155550100', accessToken: TOKEN })).status).toBe(400);
    expect((await arm({ phone: PHONE, accessToken: 'short' })).status).toBe(400);
    expect(await arm({ phone: PHONE, accessToken: TOKEN }, msg91({ type: 'error', message: 'invalid' }))).toEqual({
      status: 401,
      body: { error: 'token_invalid' },
    });
    expect(await arm({ phone: '9999900001', accessToken: TOKEN })).toEqual({ status: 401, body: { error: 'token_invalid' } });
    expect(await arm({ phone: PHONE, accessToken: TOKEN }, msg91({ type: 'success' }))).toEqual({
      status: 502,
      body: { error: 'verify_unconfirmed' },
    });
    expect(calls).toEqual([]);
  });

  it('reports database failures without leaking details, and capture falls back to sending', async () => {
    const { log } = capture();
    const { db } = fakeDb({ fail: true });
    const req = { phone: PHONE, accessToken: TOKEN };
    expect(await armBridge({ authKey: 'k', db, log, fetchImpl: msg91({ type: 'success', message: PHONE }) }, req)).toEqual({
      status: 500,
      body: { error: 'unknown' },
    });
    expect(await claimBridge({ db, log }, req)).toEqual({ status: 500, body: { error: 'unknown' } });
    expect(await captureBridgeOtp(db, PHONE, '4829', log)).toBe(false);
    expect(await captureBridgeOtp(null, PHONE, '4829', log)).toBe(false);
  });

  it('reads the authkey from MSG91_AUTHKEY', () => {
    expect(parseServerEnv({ MSG91_AUTHKEY: 'a'.repeat(24) }).MSG91_AUTHKEY).toBe('a'.repeat(24));
    expect(parseServerEnv({}).MSG91_AUTHKEY).toBeUndefined();
  });
});
