import { describe, expect, it } from 'vitest';
import { assertNoPublicSecrets, isPublicSupabaseKey, parseServerEnv } from '@/lib/env';
import { redact, REDACTED } from '@/lib/redact';
import { gateFor, sessionUserFromClaims } from '@/lib/session';
import { adminNavFor } from '@/lib/nav';
import { createLogger } from '@/server/logger';
import { FakePaymentProvider, RazorpayTestProvider } from '@/server/adapters/payments';
import { buildAdapters } from '@/server/adapters';

describe('server env', () => {
  it('defaults to the fake payment provider and console adapters', () => {
    const env = parseServerEnv({});
    expect(env.PAYMENT_PROVIDER).toBe('fake');
    expect(buildAdapters(env).payments.name).toBe('fake');
  });

  it('refuses Razorpay live keys', () => {
    expect(() =>
      parseServerEnv({
        PAYMENT_PROVIDER: 'razorpay_test',
        RAZORPAY_KEY_ID: 'rzp_live_abc',
        RAZORPAY_KEY_SECRET: 's',
        RAZORPAY_WEBHOOK_SECRET: 'w',
      }),
    ).toThrow(/TEST keys/);
    expect(() => new RazorpayTestProvider('rzp_live_abc', 's', 'w')).toThrow(/TEST keys/);
  });

  it('requires all Razorpay test secrets when razorpay_test is selected', () => {
    expect(() =>
      parseServerEnv({ PAYMENT_PROVIDER: 'razorpay_test', RAZORPAY_KEY_ID: 'rzp_test_x' }),
    ).toThrow(/needs RAZORPAY_KEY_ID/);
  });

  it('rejects secrets exposed through NEXT_PUBLIC_ variables', () => {
    expect(() => assertNoPublicSecrets({ NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY: 'x' })).toThrow(
      /NEXT_PUBLIC_/,
    );
    expect(() => assertNoPublicSecrets({ NEXT_PUBLIC_SUPABASE_ANON_KEY: 'x' })).not.toThrow();
  });
});

describe('supabase key placement', () => {
  const jwt = (role: string) =>
    `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.sig`;
  it('accepts only publishable/anon keys for the browser', () => {
    expect(isPublicSupabaseKey('sb_publishable_abc123')).toBe(true);
    expect(isPublicSupabaseKey(jwt('anon'))).toBe(true);
    expect(isPublicSupabaseKey('sb_secret_abc123')).toBe(false);
    expect(isPublicSupabaseKey(jwt('service_role'))).toBe(false);
    expect(isPublicSupabaseKey('https://example.supabase.co')).toBe(false);
  });
  it('accepts only secret keys as the service-role key', () => {
    expect(() => parseServerEnv({ SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x' })).not.toThrow();
    expect(() => parseServerEnv({ SUPABASE_SERVICE_ROLE_KEY: jwt('service_role') })).not.toThrow();
    expect(() => parseServerEnv({ SUPABASE_SERVICE_ROLE_KEY: 'sb_publishable_x' })).toThrow();
    expect(() => parseServerEnv({ SUPABASE_SERVICE_ROLE_KEY: jwt('anon') })).toThrow();
  });
});

describe('redaction', () => {
  it('removes sensitive keys and personal data patterns', () => {
    const out = redact({
      otp: '123456',
      password: 'hunter22',
      phone: '+919999900001',
      nested: {
        email: 'a@b.test',
        note: 'call 9999900001 or mail x@y.test',
        token: 'eyJa.eyJb.sig',
      },
      orderId: 'abc',
    }) as Record<string, Record<string, string> | string>;
    expect(out.otp).toBe(REDACTED);
    expect(out.password).toBe(REDACTED);
    expect(out.phone).toBe(REDACTED);
    expect((out.nested as Record<string, string>).email).toBe(REDACTED);
    expect((out.nested as Record<string, string>).note).toBe('call [phone] or mail [email]');
    expect(out.orderId).toBe('abc');
  });

  it('is applied by the logger to messages and fields', () => {
    const lines: string[] = [];
    const log = createLogger({}, 'debug', (l) => lines.push(l));
    log.info('OTP sent to 9876543210', { mobile: '9876543210', key: 'rzp_test_abc123' });
    const rec = JSON.parse(lines[0]!);
    expect(rec.msg).toBe('OTP sent to [phone]');
    expect(rec.mobile).toBe(REDACTED);
    expect(rec.key).toBe('[key]');
  });
});

describe('fake payment provider', () => {
  it('verifies genuine signatures and rejects tampered ones', async () => {
    const p = new FakePaymentProvider();
    const order = await p.createOrder({ orderId: 'o1', amountPaise: 47082, currency: 'INR' });
    const ok = p.simulateSuccess(order.providerOrderId);
    expect(p.verifyPaymentSignature({ providerOrderId: order.providerOrderId, ...ok })).toBe(true);
    expect(
      p.verifyPaymentSignature({
        providerOrderId: order.providerOrderId,
        providerPaymentId: ok.providerPaymentId,
        signature: '0'.repeat(64),
      }),
    ).toBe(false);
    const body = JSON.stringify({ event: 'payment.captured' });
    expect(p.verifyWebhookSignature(body, p.signWebhook(body))).toBe(true);
    expect(p.verifyWebhookSignature(`${body} `, p.signWebhook(body))).toBe(false);
  });

  it('refuses non-integer or zero amounts', async () => {
    const p = new FakePaymentProvider();
    await expect(
      p.createOrder({ orderId: 'o', amountPaise: 0, currency: 'INR' }),
    ).rejects.toThrow();
    await expect(
      p.createOrder({ orderId: 'o', amountPaise: 10.5, currency: 'INR' }),
    ).rejects.toThrow();
  });
});

describe('session claims', () => {
  it('derives role only from hook-issued claims, and requires an active account', () => {
    expect(
      sessionUserFromClaims({ sub: 'u', user_role: 'employer', account_status: 'active' }),
    ).toEqual({
      kind: 'employer',
      userId: 'u',
    });
    expect(
      sessionUserFromClaims({ sub: 'u', user_role: 'employer', account_status: 'suspended' }),
    ).toBeNull();
    expect(
      sessionUserFromClaims({
        sub: 'u',
        user_role: 'admin',
        admin_role: 'root',
        account_status: 'active',
      }),
    ).toEqual({
      kind: 'other',
      userId: 'u',
    });
  });

  it('gates admin pages on MFA and employer pages on role', () => {
    const admin = sessionUserFromClaims({
      sub: 'a',
      user_role: 'admin',
      admin_role: 'finance',
      account_status: 'active',
      aal: 'aal1',
    });
    expect(gateFor('admin', admin)).toBe('mfa');
    expect(gateFor('admin', { ...(admin as object), mfa: true } as never)).toBeNull();
    expect(gateFor('employer', admin)).toBe('wrong-role');
    expect(gateFor('admin', { kind: 'employer', userId: 'e' })).toBe('wrong-role');
    expect(gateFor('employer', null)).toBe('sign-in');
  });
});

it('shows admins only the navigation their role permits', () => {
  const analyst = adminNavFor('analyst').map((i) => i.href);
  expect(analyst).toEqual(['/', '/analytics']);
  expect(adminNavFor('super_admin')).toHaveLength(15);
  expect(adminNavFor('finance').map((i) => i.href)).toContain('/rewards');
  expect(adminNavFor('operations').map((i) => i.href)).not.toContain('/rewards');
  expect(adminNavFor('finance').map((i) => i.href)).toContain('/packages');
  expect(adminNavFor('finance').map((i) => i.href)).not.toContain('/candidates');
});
