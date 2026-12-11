// MSG91 OTP widget sign-in (D-119). The SDK, MSG91, the portal bridge and Supabase are all fakes.

jest.mock('@msg91comm/sendotp-react-native', () => ({
  __esModule: true,
  OTPWidget: {
    initializeWidget: jest.fn(async () => undefined),
    sendOTP: jest.fn(),
    retryOTP: jest.fn(),
    verifyOTP: jest.fn(),
    getWidgetProcess: jest.fn(),
  },
}));
const sdk = jest.requireMock<{ OTPWidget: Record<string, jest.Mock> }>(
  '@msg91comm/sendotp-react-native',
).OTPWidget;

const CFG = {
  enabled: true,
  widgetId: '366c6b6c4e4d363635373437',
  tokenAuth: 'publicWidgetToken01',
  apiUrl: 'https://app.example.in',
} as const;

jest.mock('./supabase', () => ({
  supabase: {
    auth: {
      signInWithOtp: jest.fn(async () => ({ error: null })),
      verifyOtp: jest.fn(async () => ({ error: null })),
    },
  },
}));
const mockAuth = jest.requireMock<{ supabase: { auth: Record<string, jest.Mock> } }>('./supabase')
  .supabase.auth;
jest.mock('./env', () => ({
  ...jest.requireActual('./env'),
  msg91Config: {
    enabled: true,
    widgetId: '366c6b6c4e4d363635373437',
    tokenAuth: 'publicWidgetToken01',
    apiUrl: 'https://app.example.in',
  },
}));

// eslint-disable-next-line import/first -- the mocks above must be registered first
import * as api from './api';
// eslint-disable-next-line import/first
import { parseMsg91Config } from './env';
// eslint-disable-next-line import/first
import * as msg91 from './msg91';

const PHONE = '+919876543210';
const TOKEN = 'msg91.jwt.access-token';

const reply = (status: number, body: unknown) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

/** The portal bridge: arm, then claim hands out the OTP Supabase "sent". */
function fakePortal(opts: { arm?: [number, unknown] } = {}) {
  const calls: { url: string; body: unknown }[] = [];
  const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body)) });
    if (url.endsWith('/arm')) return reply(...(opts.arm ?? [200, { ok: true }]));
    return reply(200, { otp: '918273' });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return calls;
}

beforeEach(() => {
  msg91.__resetMsg91ForTests();
  jest.clearAllMocks();
  sdk.getWidgetProcess!.mockResolvedValue({ status: 'success', data: { otpLength: 4, retryTime: 10 } });
});

describe('MSG91 widget configuration', () => {
  it('is on only with the widget id, widget token and an https portal URL', () => {
    const ok = { widgetId: CFG.widgetId, tokenAuth: CFG.tokenAuth, apiUrl: 'https://app.example.in/' };
    expect(parseMsg91Config(ok)).toEqual({ ...CFG });
    expect(parseMsg91Config({ ...ok, apiUrl: 'http://10.0.2.2:3000' })).toMatchObject({ enabled: true });
    expect(parseMsg91Config({})).toEqual({ enabled: false });
    expect(parseMsg91Config({ ...ok, tokenAuth: '' })).toEqual({ enabled: false });
    expect(parseMsg91Config({ ...ok, apiUrl: 'http://app.example.in' })).toEqual({ enabled: false });
    expect(parseMsg91Config({ ...ok, widgetId: 'has spaces in it' })).toEqual({ enabled: false });
  });
});

describe('MSG91 error mapping', () => {
  it('tells wrong, expired and exhausted codes apart', () => {
    expect(msg91.errorCode({ type: 'error', message: 'OTP not match' }, 'verify')).toBe('otp_invalid');
    expect(msg91.errorCode({ type: 'error', message: 'OTP expired' }, 'verify')).toBe('otp_expired');
    expect(msg91.errorCode({ type: 'error', message: 'verification limit exceeded', code: 704 }, 'verify')).toBe(
      'otp_attempts',
    );
    expect(msg91.errorCode({ type: 'error', message: 'Retry limit exceeded' }, 'resend')).toBe('rate_limited');
    expect(msg91.errorCode({ message: 'Network request failed' }, 'send')).toBe('network');
    expect(msg91.errorCode({ type: 'error', message: 'Mobile integration is not enabled' }, 'send')).toBe(
      'not_configured',
    );
    expect(msg91.errorCode({ type: 'error', message: 'Something odd' }, 'send')).toBe('sms_failed');
    expect(msg91.errorCode(undefined, 'verify')).toBe('unknown');
  });
});

describe('sign-in with the MSG91 widget', () => {
  it('sends with the widget, then bridges the MSG91 token into a Supabase session', async () => {
    sdk.sendOTP!.mockResolvedValue({ type: 'success', message: 'req0000000001' });
    sdk.verifyOTP!.mockResolvedValue({ type: 'success', message: TOKEN });
    const portal = fakePortal();

    expect(await api.sendOtp(PHONE)).toEqual({ length: 4, resendSeconds: 10, signedIn: false });
    expect(sdk.initializeWidget).toHaveBeenCalledWith(CFG.widgetId, CFG.tokenAuth);
    expect(sdk.sendOTP).toHaveBeenCalledWith({ identifier: '919876543210' });
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled(); // MSG91 sends the SMS, not Supabase

    await api.verifyOtp(PHONE, '4821');
    expect(sdk.verifyOTP).toHaveBeenCalledWith({ reqId: 'req0000000001', otp: '4821' });
    expect(portal).toEqual([
      { url: 'https://app.example.in/api/v1/auth/msg91/arm', body: { phone: PHONE, accessToken: TOKEN } },
      { url: 'https://app.example.in/api/v1/auth/msg91/claim', body: { phone: PHONE, accessToken: TOKEN } },
    ]);
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({ phone: PHONE, options: { channel: 'sms' } });
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ phone: PHONE, token: '918273', type: 'sms' });
  });

  it('signs straight in when MSG91 verifies the number without a code', async () => {
    sdk.sendOTP!.mockResolvedValue({ type: 'success', 'access-token': TOKEN, invisibleVerified: true });
    fakePortal();
    expect(await api.sendOtp(PHONE)).toMatchObject({ signedIn: true });
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ phone: PHONE, token: '918273', type: 'sms' });
  });

  it('keeps the code request on a wrong code, and resends by SMS', async () => {
    sdk.sendOTP!.mockResolvedValue({ type: 'success', message: 'req0000000001' });
    sdk.verifyOTP!.mockResolvedValueOnce({ type: 'error', message: 'OTP not match' });
    sdk.retryOTP!.mockResolvedValue({ type: 'success', message: 'req0000000002' });
    await api.sendOtp(PHONE);
    await expect(api.verifyOtp(PHONE, '1111')).rejects.toMatchObject({ code: 'otp_invalid' });
    await api.resendOtp(PHONE);
    expect(sdk.retryOTP).toHaveBeenCalledWith({ reqId: 'req0000000001', retryChannel: 11 });
    sdk.verifyOTP!.mockResolvedValueOnce({ type: 'error', message: 'OTP expired' });
    await expect(api.verifyOtp(PHONE, '2222')).rejects.toMatchObject({ code: 'otp_expired' });
    expect(sdk.verifyOTP).toHaveBeenLastCalledWith({ reqId: 'req0000000002', otp: '2222' });
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('retries the bridge with the accepted token, and asks for a new code once it is used', async () => {
    sdk.sendOTP!.mockResolvedValue({ type: 'success', message: 'req0000000001' });
    sdk.verifyOTP!.mockResolvedValue({ type: 'success', message: TOKEN });
    await api.sendOtp(PHONE);
    globalThis.fetch = jest.fn(async () => {
      throw new Error('Network request failed');
    }) as unknown as typeof fetch;
    await expect(api.verifyOtp(PHONE, '4821')).rejects.toMatchObject({ code: 'network' });
    fakePortal({ arm: [409, { error: 'token_used' }] });
    await expect(api.verifyOtp(PHONE, '4821')).rejects.toMatchObject({ code: 'otp_expired' });
    expect(sdk.verifyOTP).toHaveBeenCalledTimes(1); // the token was reused, not re-verified
    fakePortal();
    await api.verifyOtp(PHONE, '4821'); // the used token was dropped: MSG91 checks the code again
    expect(sdk.verifyOTP).toHaveBeenCalledTimes(2);
  });

  it('reports a portal without the bridge as not configured', async () => {
    sdk.sendOTP!.mockResolvedValue({ type: 'success', 'access-token': TOKEN });
    fakePortal({ arm: [503, { error: 'not_configured' }] });
    await expect(api.sendOtp(PHONE)).rejects.toMatchObject({ code: 'not_configured' });
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('asks for a new code when there is no request to verify', async () => {
    await expect(api.verifyOtp('+919999900009', '1234')).rejects.toMatchObject({ code: 'otp_expired' });
    await expect(api.resendOtp('+919999900009')).rejects.toMatchObject({ code: 'otp_expired' });
  });
});
