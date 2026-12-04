import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { packageFieldErrors, paiseToRupeesInput, percentToBps, rupeesToPaise, wholeOrUndefined } from '@/lib/admin-packages';
import { checkoutErrorKey, checkoutLines, fakeWebhookBody, isPackageCode, ORDER_STATUS_BADGE, parseProviderEvent } from '@/lib/payments';
import { EMPLOYER_SECTIONS, employerNavFor } from '@/lib/nav';
import { FakePaymentProvider, hmacSha256Hex, RazorpayTestProvider } from '@/server/adapters/payments';

// The payment server talks to the database through the service client; mock it to observe calls.
const rpc = vi.fn();
vi.mock('@/server/supabase', () => ({
  serviceClient: () => ({ rpc }),
  userClient: async () => ({ rpc }),
}));

describe('provider events (E5)', () => {
  it('parses a Razorpay-format event and keeps no personal data', () => {
    const raw = JSON.stringify({
      event: 'payment.captured',
      created_at: 1765000000,
      payload: {
        payment: {
          entity: {
            id: 'pay_1',
            order_id: 'order_1',
            amount: 47082,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
            email: 'person@example.test',
            contact: '+919999900000',
            vpa: 'person@upi',
          },
        },
      },
    });
    const e = parseProviderEvent(raw, 'evt_123')!;
    expect(e).toMatchObject({ eventId: 'evt_123', type: 'payment.captured' });
    expect(e.payment).toMatchObject({ id: 'pay_1', order_id: 'order_1', amount: 47082, currency: 'INR', method: 'upi' });
    const stored = JSON.stringify(e.redacted);
    expect(stored).not.toContain('person@');
    expect(stored).not.toContain('+9199');
  });

  it('derives a stable event id from the body when the header is missing or malformed', () => {
    const raw = fakeWebhookBody({ type: 'payment.failed', providerOrderId: 'o', paymentId: 'p', amountPaise: 100 });
    const a = parseProviderEvent(raw, null)!;
    const b = parseProviderEvent(raw, 'bad id; drop')!;
    expect(a.eventId).toMatch(/^sha256_[0-9a-f]{64}$/);
    expect(b.eventId).toBe(a.eventId);
    expect(a.payment).toMatchObject({ status: 'failed', error_code: 'BAD_REQUEST_ERROR' });
  });

  it('rejects bodies that are not events', () => {
    expect(parseProviderEvent('not json', null)).toBeNull();
    expect(parseProviderEvent('{"payload":{}}', null)).toBeNull();
    expect(parseProviderEvent('[]', null)).toBeNull();
  });

  it('builds baskets from package codes only', () => {
    expect(checkoutLines('standard_post', 'featured_7d')).toEqual([
      { code: 'standard_post', quantity: 1 },
      { code: 'featured_7d', quantity: 1 },
    ]);
    expect(checkoutLines('bundle_5', null)).toEqual([{ code: 'bundle_5', quantity: 1 }]);
    expect(isPackageCode('standard_post')).toBe(true);
    expect(isPackageCode("x'; drop")).toBe(false);
    expect(checkoutErrorKey('no_credits')).toBe('billing.errors.noCredits');
    expect(checkoutErrorKey('weird')).toBe('errors.unknown');
    expect(ORDER_STATUS_BADGE.paid).toBe('active');
  });
});

describe('Razorpay TEST provider (E5)', () => {
  it('creates orders through the Orders API with basic auth and checks the echo', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ id: 'order_T1', amount: 47082, currency: 'INR' }), { status: 200 }),
    );
    const p = new RazorpayTestProvider('rzp_test_abc', 'secret', 'whsec', fetchImpl as unknown as typeof fetch);
    const o = await p.createOrder({ orderId: '11111111-1111-1111-1111-111111111111', amountPaise: 47082, currency: 'INR' });
    expect(o).toEqual({ provider: 'razorpay', providerOrderId: 'order_T1', amountPaise: 47082, currency: 'INR' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.razorpay.com/v1/orders');
    expect((init.headers as Record<string, string>).authorization).toBe(
      `Basic ${Buffer.from('rzp_test_abc:secret').toString('base64')}`,
    );
    expect(JSON.parse(init.body as string)).toMatchObject({ amount: 47082, currency: 'INR' });
    expect(p.publicKeyId).toBe('rzp_test_abc');
  });

  it('refuses a provider order whose amount differs, failed calls and live keys', async () => {
    const wrong = new RazorpayTestProvider('rzp_test_abc', 's', 'w', (async () =>
      new Response(JSON.stringify({ id: 'order_T2', amount: 1, currency: 'INR' }))) as unknown as typeof fetch);
    await expect(wrong.createOrder({ orderId: 'x', amountPaise: 47082, currency: 'INR' })).rejects.toThrow(/mismatch/);
    const down = new RazorpayTestProvider('rzp_test_abc', 's', 'w', (async () =>
      new Response('{}', { status: 401 })) as unknown as typeof fetch);
    await expect(down.createOrder({ orderId: 'x', amountPaise: 47082, currency: 'INR' })).rejects.toThrow(/401/);
    expect(() => new RazorpayTestProvider('rzp_live_abc', 's', 'w')).toThrow(/TEST keys/);
    expect(() => new RazorpayTestProvider('rzp_test_', 's', 'w')).toThrow(/TEST keys/);
  });
});

describe('webhook processing (E5)', () => {
  beforeEach(() => {
    rpc.mockReset();
    vi.stubEnv('PAYMENT_PROVIDER', 'fake');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('refuses a bad signature before storing anything', async () => {
    const { processWebhook } = await import('@/server/payments');
    const body = fakeWebhookBody({ type: 'payment.captured', providerOrderId: 'o', paymentId: 'p', amountPaise: 47082 });
    expect(await processWebhook(body, 'deadbeef', 'evt_1')).toEqual({ status: 400, result: 'invalid_signature' });
    expect(await processWebhook(body, null, 'evt_1')).toEqual({ status: 400, result: 'invalid_signature' });
    // Signed with another secret (an attacker's).
    expect((await processWebhook(body, hmacSha256Hex('other', body), 'evt_1')).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('passes a verified event to the database once, with redacted payload', async () => {
    const { processWebhook } = await import('@/server/payments');
    rpc.mockResolvedValue({ data: { ok: true, result: 'paid' }, error: null });
    const body = fakeWebhookBody({ type: 'payment.captured', providerOrderId: 'fake_order_1', paymentId: 'fake_pay_1', amountPaise: 47082 });
    const sig = new FakePaymentProvider().signWebhook(body);
    expect(await processWebhook(body, sig, 'evt_ok')).toEqual({ status: 200, result: 'paid' });
    expect(rpc).toHaveBeenCalledWith('payment_process_event', expect.objectContaining({
      p_provider: 'fake',
      p_event_id: 'evt_ok',
      p_event_type: 'payment.captured',
      p_payment: expect.objectContaining({ id: 'fake_pay_1', order_id: 'fake_order_1', amount: 47082 }),
    }));
  });

  it('answers 500 on a database error so the provider retries', async () => {
    const { processWebhook } = await import('@/server/payments');
    rpc.mockResolvedValue({ data: null, error: { code: '57014' } });
    const body = fakeWebhookBody({ type: 'payment.captured', providerOrderId: 'o', paymentId: 'p', amountPaise: 1 });
    expect((await processWebhook(body, new FakePaymentProvider().signWebhook(body), null)).status).toBe(500);
  });

  it('records a browser callback only after verifying its signature', async () => {
    const { recordCheckoutCallback } = await import('@/server/payments');
    rpc.mockResolvedValue({ data: { ok: true }, error: null });
    expect(await recordCheckoutCallback({ providerOrderId: 'o', providerPaymentId: 'p', signature: 'bad' })).toEqual({
      ok: false,
      error: 'signature',
    });
    expect(rpc).not.toHaveBeenCalled();
    const fake = new FakePaymentProvider();
    const ok = fake.simulateSuccess('o');
    expect(await recordCheckoutCallback({ providerOrderId: 'o', providerPaymentId: ok.providerPaymentId, signature: ok.signature })).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('payment_record_callback', { p_provider: 'fake', p_provider_order_id: 'o', p_payment_id: ok.providerPaymentId });
  });
});

describe('admin price list helpers (E5)', () => {
  it('converts rupees and GST percentages exactly', () => {
    expect(rupeesToPaise('399')).toBe(39900);
    expect(rupeesToPaise('1,499')).toBe(149900);
    expect(rupeesToPaise('₹199.5')).toBe(19950);
    expect(rupeesToPaise('10.005')).toBeNull();
    expect(rupeesToPaise('-5')).toBeNull();
    expect(rupeesToPaise('abc')).toBeNull();
    expect(percentToBps('18')).toBe(1800);
    expect(percentToBps('12.5')).toBe(1250);
    expect(percentToBps('180')).toBeNull();
    expect(wholeOrUndefined('')).toBeUndefined();
    expect(wholeOrUndefined('30')).toBe(30);
    expect(wholeOrUndefined('3.5')).toBeNaN();
    expect(paiseToRupeesInput(39900)).toBe('399');
    expect(paiseToRupeesInput(19950)).toBe('199.50');
  });

  it('maps database errors onto form fields', () => {
    expect(packageFieldErrors({ price_paise: 'range', is_purchasable: 'not_allowed', reason: 'required' })).toEqual({
      price: 'validation.outOfRange',
      isPurchasable: 'admin.packages.errors.notAllowed',
      reason: 'validation.required',
    });
  });
});

describe('billing navigation (E5)', () => {
  it('billing is a real page now and stays limited to billing.view', () => {
    expect(EMPLOYER_SECTIONS).not.toContain('billing');
    expect(employerNavFor(['billing.view']).main.map((i) => i.href)).toContain('/billing');
    expect(employerNavFor(['jobs.publish']).main.map((i) => i.href)).not.toContain('/billing');
  });
});

describe('side navigation current item', () => {
  it('marks only the most specific matching link', async () => {
    const { currentNavHref } = await import('@/lib/nav');
    const hrefs = ['/dashboard', '/jobs', '/jobs/new', '/billing', '/'];
    expect(currentNavHref('/jobs/new', hrefs)).toBe('/jobs/new');
    expect(currentNavHref('/jobs/123/edit', hrefs)).toBe('/jobs');
    expect(currentNavHref('/jobs', hrefs)).toBe('/jobs');
    expect(currentNavHref('/billing/orders/1', hrefs)).toBe('/billing');
    expect(currentNavHref('/', hrefs)).toBe('/');
    expect(currentNavHref('/team', hrefs)).toBeUndefined();
    expect(currentNavHref('/jobsx', hrefs)).toBeUndefined();
  });
});
