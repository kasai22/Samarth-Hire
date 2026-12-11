import type { ErrorEvent } from '@sentry/react-native';

import { scrubBreadcrumb, scrubEvent, scrubUrl } from './crash-reporting';
import { redactString } from './redact';

jest.mock('@sentry/react-native', () => ({
  __esModule: true,
  init: jest.fn(),
  captureException: jest.fn(),
}));
const mockSentry = jest.requireMock<{ init: jest.Mock; captureException: jest.Mock }>(
  '@sentry/react-native',
);

describe('crash report redaction', () => {
  it('removes phone numbers, emails, UPI IDs, tokens, keys and OTP-like numbers', () => {
    expect(
      redactString(
        'sms to +91 98765 43210 / 9876543210, mail asha@example.com, upi asha.k@okaxis, otp 123456, ' +
          'jwt eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.sig, key sb_publishable_abc123',
      ),
    ).toBe('sms to [phone] / [phone], mail [email], upi [upi], otp [number], jwt [jwt], key [key]');
  });

  it('keeps only the origin and path of network breadcrumbs, cutting Storage object paths', () => {
    expect(scrubUrl('https://ref.supabase.co/rest/v1/rpc/apply_to_job?phone=eq.9876543210')).toBe(
      'https://ref.supabase.co/rest/v1/rpc/apply_to_job',
    );
    expect(
      scrubUrl('https://ref.supabase.co/storage/v1/object/cvs/7d4f9c1e/Asha_Kumari_CV.pdf'),
    ).toBe('https://ref.supabase.co/storage/v1/object/cvs/[object]');
    expect(
      scrubUrl('https://ref.supabase.co/storage/v1/object/sign/cvs/7d4f9c1e/Asha.pdf?token=x'),
    ).toBe('https://ref.supabase.co/storage/v1/object/sign/cvs/[object]');
    expect(scrubUrl('not a url')).toBe('[url]');
  });

  it('drops console breadcrumbs and redacts the rest', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'Asha 9876543210' })).toBeNull();
    expect(
      scrubBreadcrumb({
        category: 'fetch',
        message: 'call 9876543210',
        data: { url: 'https://ref.supabase.co/auth/v1/otp?x=1', method: 'POST', phone: '+91…' },
      }),
    ).toEqual({
      category: 'fetch',
      message: 'call [phone]',
      data: { url: 'https://ref.supabase.co/auth/v1/otp', method: 'POST', phone: '[REDACTED]' },
    });
  });

  it('strips the user, request, device name and personal data from events', () => {
    const event = {
      type: undefined,
      message: 'failed for asha@example.com',
      user: { id: 'u1', ip_address: '1.2.3.4' },
      request: { url: 'https://x', data: 'otp=123456' },
      exception: { values: [{ type: 'Error', value: 'payout to asha@okaxis failed' }] },
      extra: { full_name: 'Asha Kumari', count: 2 },
      breadcrumbs: [
        { category: 'console', message: 'x' },
        { category: 'navigation', message: 'to /job/abc' },
      ],
      contexts: { device: { name: "Asha's phone", model: 'Redmi 9' }, os: { name: 'Android' } },
    } as unknown as ErrorEvent;
    const out = scrubEvent(event);
    expect(out.user).toBeUndefined();
    expect(out.request).toBeUndefined();
    expect(out.message).toBe('failed for [email]');
    expect(out.exception?.values?.[0]?.value).toBe('payout to [upi] failed');
    expect(out.extra).toEqual({ full_name: '[REDACTED]', count: 2 });
    expect(out.breadcrumbs).toEqual([{ category: 'navigation', message: 'to /job/abc' }]);
    expect(out.contexts?.device).toEqual({ model: 'Redmi 9' });
    expect(out.contexts?.os).toEqual({ name: 'Android' });
  });
});

describe('switching reporting on', () => {
  const devFlag = globalThis as unknown as { __DEV__: boolean };
  const load = (dsn: string | undefined, dev: boolean) => {
    const before = {
      dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
      dev: devFlag.__DEV__,
    };
    if (dsn === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    else process.env.EXPO_PUBLIC_SENTRY_DSN = dsn;
    devFlag.__DEV__ = dev;
    let mod: typeof import('./crash-reporting') | undefined;
    jest.isolateModules(() => {
      mod = jest.requireActual('./crash-reporting');
    });
    if (before.dsn === undefined) delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    else process.env.EXPO_PUBLIC_SENTRY_DSN = before.dsn;
    devFlag.__DEV__ = before.dev;
    return mod!;
  };
  const DSN = 'https://abc123@o1.ingest.sentry.io/42';
  beforeEach(() => jest.clearAllMocks());

  it('does nothing without a DSN', () => {
    const m = load(undefined, false);
    m.initCrashReporting();
    m.reportRenderError(new Error('x'));
    expect(mockSentry.init).not.toHaveBeenCalled();
    expect(mockSentry.captureException).not.toHaveBeenCalled();
  });

  it('does nothing in a Metro development session, even with a DSN', () => {
    const m = load(DSN, true);
    m.initCrashReporting();
    expect(mockSentry.init).not.toHaveBeenCalled();
  });

  it('starts with privacy settings and reports caught render errors when a DSN is set', () => {
    const m = load(DSN, false);
    m.initCrashReporting();
    expect(mockSentry.init).toHaveBeenCalledWith(
      expect.objectContaining({
        dsn: DSN,
        sendDefaultPii: false,
        attachScreenshot: false,
        attachViewHierarchy: false,
        enableUserInteractionTracing: false,
      }),
    );
    const error = new Error('render failed');
    m.reportRenderError(error);
    expect(mockSentry.captureException).toHaveBeenCalledWith(error, {
      tags: { caught_by: 'error_boundary' },
    });
  });
});
