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
    email: consoleEmailSender(log.child({ adapter: 'email' })),
    sms: consoleSmsSender(log.child({ adapter: 'sms' })),
    push:
      env.PUSH_PROVIDER === 'expo'
        ? expoPushSender({ accessToken: env.EXPO_ACCESS_TOKEN })
        : consolePushSender(log.child({ adapter: 'push' })),
    analytics:
      env.ANALYTICS_PROVIDER === 'none'
        ? noopAnalytics
        : consoleAnalytics(log.child({ adapter: 'analytics' })),
    errors: consoleErrorReporter(log.child({ adapter: 'errors' })),
  };
}

let cached: Adapters | undefined;

/** Process-wide adapters, built from validated server env on first use. */
export function adapters(): Adapters {
  cached ??= buildAdapters(parseServerEnv(process.env));
  return cached;
}
