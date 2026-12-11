// Release Phase 4: integration adapters with live operations off. Every network call is a stub;
// nothing here reaches Resend, MSG91, Sentry or Razorpay.
import { describe, expect, it, vi } from 'vitest';
import { buildCsp, makeNonce } from '@/lib/csp';
import { parseServerEnv } from '@/lib/env';
import { fakeRefundWebhookBody, parseProviderEvent } from '@/lib/payments';
import { signStandardWebhook, verifyStandardWebhook } from '@/lib/standard-webhooks';
import { renderEmail, resendEmailSender, safeEmailLink } from '@/server/adapters/email';
import { FakePaymentProvider, type PaymentProvider } from '@/server/adapters/payments';
import { buildSentryEvent, parseSentryDsn, sentryErrorReporter } from '@/server/adapters/sentry';
import { indianMobile, msg91SmsSender } from '@/server/adapters/sms';
import { createLogger } from '@/server/logger';
import { reconcilePayments, reconcileRefunds, type RpcClient } from '@/server/reconcile';
import { runJobs } from '@/server/scheduled-jobs';

const capture = () => {
  const lines: string[] = [];
  return { lines, log: createLogger({}, 'debug', (l) => lines.push(l)) };
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('provider configuration', () => {
  it('needs every value a provider uses, and refuses live Razorpay with a clear message', () => {
    expect(() => parseServerEnv({ EMAIL_PROVIDER: 'resend' })).toThrow(/RESEND_API_KEY, EMAIL_FROM/);
    expect(parseServerEnv({ EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_x', EMAIL_FROM: 'Samarth Hire <no-reply@example.com>' }).EMAIL_PROVIDER).toBe('resend');
    expect(() => parseServerEnv({ EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_x', EMAIL_FROM: 'not an address' })).toThrow(/EMAIL_FROM/);
    expect(() => parseServerEnv({ SMS_PROVIDER: 'msg91', MSG91_AUTH_KEY: 'k' })).toThrow(/MSG91_OTP_TEMPLATE_ID.*SEND_SMS_HOOK_SECRET/);
    expect(() => parseServerEnv({ SMS_SENDER_ID: 'samrth' })).toThrow(/6-letter DLT header/);
    expect(() => parseServerEnv({ ERROR_REPORTER: 'sentry' })).toThrow(/SENTRY_DSN/);
    expect(() => parseServerEnv({ SENTRY_DSN: 'http://abc@sentry.example/1' })).toThrow(/SENTRY_DSN/);
    expect(() => parseServerEnv({ PAYMENT_PROVIDER: 'razorpay_live' })).toThrow(/Live Razorpay is not part of this build/);
    expect(() => parseServerEnv({ RAZORPAY_KEY_ID: 'rzp_live_abc' })).toThrow(/TEST keys/);
  });
});

describe('email', () => {
  it('renders the invitation from i18n, escaping every value', () => {
    const r = renderEmail('team_invitation', {
      company: '<script>alert(1)</script> & Co',
      role: 'hr_admin',
      link: 'https://app.example.in/invite/abc',
    });
    expect(r.subject).toBe("You're invited to join <script>alert(1)</script> & Co on Samarth Hire");
    expect(r.html).not.toContain('<script>alert(1)</script>');
    expect(r.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; Co');
    expect(r.text).toContain('as HR Admin');
    expect(r.text).toContain('https://app.example.in/invite/abc');
    expect(renderEmail('team_invitation', { company: 'Acme', role: 'owner', link: 'http://localhost:3000/invite/x' }, 'te').subject).toContain('Acme');
  });

  it('refuses unknown templates and unsafe links', () => {
    expect(() => renderEmail('marketing_blast', {})).toThrow(/unknown_email_template/);
    expect(() => renderEmail('team_invitation', { company: 'A', role: 'owner', link: 'javascript:alert(1)' })).toThrow(/unsafe_email_link/);
    expect(safeEmailLink('http://evil.example/x')).toBeNull();
    expect(safeEmailLink('https://ok.example/x')).toBe('https://ok.example/x');
  });

  it('sends through Resend with an idempotency key and never logs the address', async () => {
    const { lines, log } = capture();
    const fetchImpl = vi.fn(async () => json(200, { id: 'em_1' }));
    const sender = resendEmailSender({ apiKey: 're_secret', from: 'Samarth Hire <no-reply@example.com>', log, fetchImpl });
    const r = await sender.send({ to: 'person@example.com', template: 'team_invitation', params: { company: 'Acme', role: 'recruiter', link: 'https://x.example/i' }, dedupeKey: 'team_invitation:1' });
    expect(r.id).toBe('em_1');
    const [url, init] = fetchImpl.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>)['idempotency-key']).toBe('team_invitation:1');
    expect(JSON.parse(String(init.body)).to).toEqual(['person@example.com']);
    expect(lines.join('\n')).not.toContain('person@example.com');
    expect(lines.join('\n')).not.toContain('re_secret');
  });

  it('reports a provider refusal as an error (never as sent)', async () => {
    const { log } = capture();
    const sender = resendEmailSender({ apiKey: 'k', from: 'a@b.co', log, fetchImpl: async () => json(422, { name: 'validation_error' }) });
    await expect(
      sender.send({ to: 'x@y.co', template: 'team_invitation', params: { company: 'A', role: 'owner', link: 'https://x.example' }, dedupeKey: 'd' }),
    ).rejects.toThrow(/validation_error/);
  });
});

describe('SMS (India, DLT)', () => {
  it('accepts Indian mobile numbers only', () => {
    expect(indianMobile('+91 98765 43210')).toBe('919876543210');
    expect(indianMobile('9876543210')).toBe('919876543210');
    expect(indianMobile('919876543210')).toBe('919876543210');
    expect(indianMobile('+1 415 555 0100')).toBeNull();
    expect(indianMobile('5876543210')).toBeNull();
  });

  it('sends the registered template and never logs the code', async () => {
    const { lines, log } = capture();
    const fetchImpl = vi.fn(async () => json(200, { type: 'success', message: 'req_1' }));
    const sms = msg91SmsSender({ authKey: 'auth_secret', templates: { otp: 'tmpl12345678' }, log, fetchImpl });
    expect(await sms.send({ to: '+919876543210', template: 'otp', params: { otp: '482913' } })).toEqual({ id: 'req_1' });
    const body = JSON.parse(String((fetchImpl.mock.calls[0]! as unknown as [string, RequestInit])[1].body));
    expect(body).toEqual({ template_id: 'tmpl12345678', short_url: '0', recipients: [{ mobiles: '919876543210', otp: '482913' }] });
    const logged = lines.join('\n');
    expect(logged).not.toContain('482913');
    expect(logged).not.toContain('9876543210');
    expect(logged).not.toContain('auth_secret');
    await expect(sms.send({ to: '+919876543210', template: 'promo', params: {} })).rejects.toThrow(/not_registered/);
    await expect(sms.send({ to: '+14155550100', template: 'otp', params: { otp: '1' } })).rejects.toThrow(/invalid_number/);
    const failing = msg91SmsSender({ authKey: 'k', templates: { otp: 't' }, log, fetchImpl: async () => json(200, { type: 'error', message: 'DLT template mismatch' }) });
    await expect(failing.send({ to: '9876543210', template: 'otp', params: { otp: '1' } })).rejects.toThrow(/sms_send_failed/);
  });

  it('verifies Supabase hook signatures (Standard Webhooks)', () => {
    const secret = `v1,whsec_${Buffer.from('a-32-byte-secret-for-unit-tests!').toString('base64')}`;
    const now = 1_800_000_000;
    const body = '{"user":{"phone":"919876543210"},"sms":{"otp":"123456"}}';
    const sig = signStandardWebhook(secret, 'msg_1', now, body);
    const h = { id: 'msg_1', timestamp: String(now), signature: `v1,bogus ${sig}` };
    expect(verifyStandardWebhook(secret, h, body, now)).toBe(true);
    expect(verifyStandardWebhook(secret, h, body.replace('123456', '000000'), now)).toBe(false);
    expect(verifyStandardWebhook(secret, { ...h, id: 'msg_2' }, body, now)).toBe(false);
    expect(verifyStandardWebhook(secret, h, body, now + 301)).toBe(false);
    expect(verifyStandardWebhook(secret, { ...h, signature: null }, body, now)).toBe(false);
  });
});

describe('error reporting', () => {
  it('parses DSNs', () => {
    expect(parseSentryDsn('https://abc123@o1.ingest.sentry.io/42')).toEqual({ key: 'abc123', envelopeUrl: 'https://o1.ingest.sentry.io/api/42/envelope/' });
    expect(parseSentryDsn('nope')).toBeNull();
  });

  it('redacts personal data from messages and context', () => {
    const e = new Error('OTP 123456 for 9876543210 failed for ravi@example.com');
    const ev = buildSentryEvent(e, { route: '/jobs/[id]', phone: '9876543210', token: 'abc', nested: { email: 'x@y.co' } }, 'preview');
    const text = JSON.stringify(ev);
    expect(text).not.toContain('9876543210');
    expect(text).not.toContain('ravi@example.com');
    expect(text).not.toContain('x@y.co');
    expect(ev.tags.route).toBe('/jobs/[id]');
    expect(ev.environment).toBe('preview');
    expect(ev.exception.values[0]!.stacktrace?.frames.length).toBeGreaterThan(0);
  });

  it('sends envelopes with the key header, at most N a minute, and never throws', async () => {
    const { log } = capture();
    const fetchImpl = vi.fn(async () => new Response('', { status: 200 }));
    let t = 0;
    const r = sentryErrorReporter({ dsn: 'https://abc@sentry.example/7', environment: 'test', log, fetchImpl, perMinute: 2, now: () => t });
    r.capture(new Error('a'));
    r.capture(new Error('b'));
    r.capture(new Error('c'));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('https://sentry.example/api/7/envelope/');
    expect((init.headers as Record<string, string>)['x-sentry-auth']).toContain('sentry_key=abc');
    t = 61_000;
    r.capture(new Error('d'));
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const broken = sentryErrorReporter({ dsn: 'https://abc@sentry.example/7', environment: 'test', log, fetchImpl: async () => { throw new Error('down'); } });
    expect(() => broken.capture(new Error('x'))).not.toThrow();
  });
});

describe('refund webhooks and reconciliation', () => {
  const REFUND = '2b7c1e2a-0000-4000-8000-000000000001';
  it('parses Razorpay refund events with our refund id from notes', () => {
    const e = parseProviderEvent(
      fakeRefundWebhookBody({ type: 'refund.processed', refundId: REFUND, providerRefundId: 'rfnd_1', paymentId: 'pay_1', amountPaise: 39900 }),
      'evt_1',
    )!;
    expect(e.kind).toBe('refund');
    expect(e.refund).toEqual({ id: 'rfnd_1', payment_id: 'pay_1', amount: 39900, currency: 'INR', status: 'processed', samarth_refund_id: REFUND });
    expect(e.redacted).toHaveProperty('refund');
    const p = parseProviderEvent(JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1' } } } }), null)!;
    expect(p.kind).toBe('payment');
    expect(p.refund).toBeNull();
  });

  const db = (responses: Record<string, unknown>) => {
    const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
    const client: RpcClient = {
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        return { data: responses[fn] ?? { ok: true }, error: null };
      },
    };
    return { calls, client };
  };
  const gateway = (over: Partial<PaymentProvider>): PaymentProvider => Object.assign(new FakePaymentProvider(), { name: 'razorpay' as const }, over);

  it('feeds captures found at the gateway through the idempotent event path', async () => {
    const d = db({ payment_reconciliation_candidates: [{ order_id: 'o1', provider: 'razorpay', provider_order_id: 'order_1' }, { order_id: 'o2', provider: 'fake', provider_order_id: 'x' }] });
    const p = gateway({
      fetchOrderPayments: async () => [
        { id: 'pay_9', order_id: 'order_1', amount: 39900, currency: 'INR', status: 'captured', method: 'upi', error_code: null, error_reason: null },
        { id: 'pay_8', order_id: 'order_1', amount: 39900, currency: 'INR', status: 'failed', method: 'upi', error_code: 'X', error_reason: null },
      ],
    });
    expect(await reconcilePayments(d.client, p)).toEqual({ checked: 2, updated: 1, skipped: 1, errors: 0 });
    const ev = d.calls.find((c) => c.fn === 'payment_process_event')!;
    expect(ev.args).toMatchObject({ p_provider: 'razorpay', p_event_id: 'reconcile:pay_9', p_event_type: 'payment.captured' });
  });

  it('records final gateway refund states and leaves pending ones alone', async () => {
    const d = db({
      payment_pending_refunds: [
        { refund_id: REFUND, provider: 'razorpay', provider_refund_id: 'rfnd_1', provider_payment_id: 'pay_1' },
        { refund_id: 'r2', provider: 'razorpay', provider_refund_id: 'rfnd_2', provider_payment_id: 'pay_2' },
      ],
    });
    const p = gateway({
      fetchRefund: async (_pay, id) => (id === 'rfnd_1' ? { id, amount: 39900, status: 'processed' as const } : { id, amount: 1, status: 'pending' as const }),
    });
    expect(await reconcileRefunds(d.client, p)).toEqual({ checked: 2, updated: 1, skipped: 1, errors: 0 });
    expect(d.calls.find((c) => c.fn === 'payment_process_refund_event')!.args).toMatchObject({
      p_event_id: 'reconcile:rfnd_1:processed',
      p_event_type: 'refund.processed',
      p_refund: { id: 'rfnd_1', amount: 39900, samarth_refund_id: REFUND },
    });
  });

  it('counts gateway errors without stopping', async () => {
    const d = db({ payment_pending_refunds: [{ refund_id: 'r', provider: 'razorpay', provider_refund_id: 'x', provider_payment_id: 'y' }] });
    const p = gateway({ fetchRefund: async () => { throw new Error('timeout'); } });
    expect(await reconcileRefunds(d.client, p)).toMatchObject({ errors: 1 });
  });
});

describe('scheduled job runner', () => {
  it('runs every task independently and never fakes a push send', async () => {
    const client: RpcClient = {
      rpc: async (fn) => {
        if (fn === 'payment_reconciliation_candidates') return { data: null, error: { code: '42501' } };
        if (fn === 'scheduled_jobs_status') return { data: { pg_cron: true, jobs: [{ name: 'samarth-expire-jobs', active: true, last_status: 'succeeded' }] }, error: null };
        return { data: [], error: null };
      },
    };
    const push = { name: 'console' as const, send: vi.fn() };
    const r = await runJobs(client, { push, payments: new FakePaymentProvider() });
    expect(r.push).toEqual({ status: 'not_configured', reason: 'PUSH_PROVIDER is console' });
    expect(push.send).not.toHaveBeenCalled();
    expect(r.payments).toMatchObject({ status: 'error' });
    expect(r.refunds).toMatchObject({ status: 'ok' });
    expect(r.cron).toEqual({ status: 'ok', result: { jobs: 1 } });
  });

  it('reports unhealthy or missing database schedules', async () => {
    const status = (s: unknown): RpcClient => ({ rpc: async () => ({ data: s, error: null }) });
    const a = { push: { name: 'console' as const, send: vi.fn() }, payments: new FakePaymentProvider() };
    expect((await runJobs(status({ pg_cron: false, jobs: [] }), a, ['cron'])).cron).toMatchObject({ status: 'not_configured' });
    expect(
      (await runJobs(status({ pg_cron: true, jobs: [{ name: 'samarth-job-alerts', active: true, last_status: 'failed' }] }), a, ['cron'])).cron,
    ).toEqual({ status: 'error', error: 'unhealthy:samarth-job-alerts' });
  });
});

describe('content security policy', () => {
  it('builds a nonce policy per surface', () => {
    const app = buildCsp({ nonce: 'abc', supabaseUrl: 'https://xyz.supabase.co', surface: 'app', dev: false, https: true });
    expect(app).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(app).toContain('connect-src \'self\' https://xyz.supabase.co wss://xyz.supabase.co https://api.razorpay.com');
    expect(app).toContain('frame-src https://api.razorpay.com https://checkout.razorpay.com');
    expect(app).toContain('upgrade-insecure-requests');
    expect(app).not.toContain('unsafe-eval');
    const admin = buildCsp({ nonce: 'n', surface: 'admin', dev: true, https: false });
    expect(admin).toContain("frame-src 'none'");
    expect(admin).not.toContain('razorpay');
    expect(admin).toContain("'unsafe-eval'");
    expect(makeNonce()).not.toBe(makeNonce());
    expect(makeNonce()).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});
