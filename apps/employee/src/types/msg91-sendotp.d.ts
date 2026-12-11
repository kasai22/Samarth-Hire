// Types for the part of @msg91comm/sendotp-react-native the app uses (lib/msg91.ts). The package
// publishes TypeScript source that does not type-check against this React Native version, so
// tsconfig "paths" points the compiler here; Metro and Jest still load the real package.
declare module '@msg91comm/sendotp-react-native' {
  interface Msg91Reply {
    type?: unknown;
    status?: unknown;
    message?: unknown;
    code?: unknown;
    'access-token'?: unknown;
    data?: { otpLength?: unknown; retryTime?: unknown };
  }
  export const OTPWidget: {
    initializeWidget(widgetId: string, tokenAuth: string): Promise<void>;
    sendOTP(body: { identifier: string }): Promise<Msg91Reply | undefined>;
    retryOTP(body: { reqId: string; retryChannel: number }): Promise<Msg91Reply | undefined>;
    verifyOTP(body: { reqId: string; otp: string }): Promise<Msg91Reply | undefined>;
    getWidgetProcess(): Promise<Msg91Reply | undefined>;
  };
}
