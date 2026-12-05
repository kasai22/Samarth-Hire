import 'server-only';
import type { AnalyticsAdapter } from '@samarth/shared';
import { parseServerEnv, type ServerEnv } from '@/lib/env';
import { logger as rootLogger, type Logger } from '../logger';
import {
  consoleAnalytics,
  consoleEmailSender,
  consoleErrorReporter,
  consolePushSender,
  consoleSmsSender,
  noopAnalytics,
  type EmailSender,
  type ErrorReporter,
  type PushSender,
  type SmsSender,
} from './messaging';
import { FakePaymentProvider, RazorpayTestProvider, type PaymentProvider } from './payments';
import { expoPushSender } from './expo-push';
import { resendEmailSender } from './email';
import { msg91SmsSender } from './sms';
import { sentryErrorReporter } from './sentry';

export interface Adapters {
  payments: PaymentProvider;
  email: EmailSender;
  sms: SmsSender;
  push: PushSender;
  analytics: AnalyticsAdapter;
  errors: ErrorReporter;
}

export function buildAdapters(env: ServerEnv, log: Logger = rootLogger): Adapters {
  const payments: PaymentProvider =
    env.PAYMENT_PROVIDER === 'razorpay_test'
      ? new RazorpayTestProvider(
          env.RAZORPAY_KEY_ID!,
          env.RAZORPAY_KEY_SECRET!,
          env.RAZORPAY_WEBHOOK_SECRET!,
        )
      : new FakePaymentProvider();
  return {
    payments,
    email:
      env.EMAIL_PROVIDER === 'resend'
        ? resendEmailSender({
            apiKey: env.RESEND_API_KEY!,
            from: env.EMAIL_FROM!,
            replyTo: env.EMAIL_REPLY_TO,
            log: log.child({ adapter: 'email' }),
          })
        : consoleEmailSender(log.child({ adapter: 'email' })),
    sms:
      env.SMS_PROVIDER === 'msg91'
        ? msg91SmsSender({
            authKey: env.MSG91_AUTH_KEY!,
            templates: { otp: env.MSG91_OTP_TEMPLATE_ID! },
            log: log.child({ adapter: 'sms' }),
          })
        : consoleSmsSender(log.child({ adapter: 'sms' })),
    push:
      env.PUSH_PROVIDER === 'expo'
        ? expoPushSender({ accessToken: env.EXPO_ACCESS_TOKEN })
        : consolePushSender(log.child({ adapter: 'push' })),
    analytics:
      env.ANALYTICS_PROVIDER === 'none'
        ? noopAnalytics
        : consoleAnalytics(log.child({ adapter: 'analytics' })),
    errors:
      env.ERROR_REPORTER === 'sentry'
        ? sentryErrorReporter({
            dsn: env.SENTRY_DSN!,
            environment: env.SENTRY_ENVIRONMENT ?? env.SAMARTH_ENV ?? env.VERCEL_ENV ?? env.NODE_ENV,
            log: log.child({ adapter: 'errors' }),
          })
        : consoleErrorReporter(log.child({ adapter: 'errors' })),
  };
}

let cached: Adapters | undefined;

/** Process-wide adapters, built from validated server env on first use. */
export function adapters(): Adapters {
  cached ??= buildAdapters(parseServerEnv(process.env));
  return cached;
}
