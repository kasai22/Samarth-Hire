// Outbound messaging, analytics and error-reporting boundaries. MVP development uses console
// implementations that log redacted envelopes only. Real providers are chosen per slice (S1 email,
// S8 push) and plug in behind these interfaces without changing callers.
import {
  sanitizeEventProps,
  type AnalyticsAdapter,
  type AnalyticsEvent,
  type AnalyticsProps,
} from '@samarth/shared';
import type { Logger } from '../logger';

export interface EmailMessage {
  to: string;
  template: string; // template id; bodies are rendered from i18n templates, never free text
  params: Record<string, string | number>;
  dedupeKey: string;
}
export interface EmailSender {
  send(msg: EmailMessage): Promise<{ id: string }>;
}

export interface SmsMessage {
  to: string;
  template: string;
  params: Record<string, string | number>;
}
/** OTP SMS is sent by Supabase Auth itself; this adapter is for non-OTP service messages only. */
export interface SmsSender {
  send(msg: SmsMessage): Promise<{ id: string }>;
}

export interface PushMessage {
  tokens: string[];
  titleKey: string;
  bodyKey: string;
  data: Record<string, string>; // ids and links only (D-56)
}
export interface PushSender {
  send(msg: PushMessage): Promise<{ accepted: number }>;
}

export interface ErrorReporter {
  capture(error: unknown, context?: Record<string, unknown>): void;
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(++seq).toString(36)}`;

export function consoleEmailSender(log: Logger): EmailSender {
  return {
    async send(msg) {
      const id = nextId('email');
      log.info('email.send (console)', {
        id,
        template: msg.template,
        dedupeKey: msg.dedupeKey,
        to: msg.to,
      });
      return { id };
    },
  };
}

export function consoleSmsSender(log: Logger): SmsSender {
  return {
    async send(msg) {
      const id = nextId('sms');
      log.info('sms.send (console)', { id, template: msg.template, to: msg.to });
      return { id };
    },
  };
}

export function consolePushSender(log: Logger): PushSender {
  return {
    async send(msg) {
      log.info('push.send (console)', {
        titleKey: msg.titleKey,
        count: msg.tokens.length,
        data: msg.data,
      });
      return { accepted: msg.tokens.length };
    },
  };
}

export function consoleAnalytics(log: Logger): AnalyticsAdapter {
  return {
    track<E extends AnalyticsEvent>(event: E, props?: AnalyticsProps<E>) {
      log.debug('analytics.track (console)', {
        event,
        props: sanitizeEventProps(event, (props ?? {}) as Record<string, unknown>),
      });
    },
  };
}

export const noopAnalytics: AnalyticsAdapter = { track() {} };

export function consoleErrorReporter(log: Logger): ErrorReporter {
  return {
    capture(error, context) {
      log.error('error.captured', { error, ...context });
    },
  };
}
