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
  /** 'console' only logs: callers must never tell a user that a console email was delivered (D-85). */
  readonly name: 'console';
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

/** One rendered push to one device. Data carries ids and an in-app link only (D-56, D-75). */
export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, string>;
}
/** Per-message outcome: retry for transient failures; invalidToken when the device is gone. */
export type PushTicket =
  { ok: true } | { ok: false; error: string; retry: boolean; invalidToken: boolean };
export interface PushSender {
  readonly name: 'console' | 'expo';
  send(messages: PushMessage[]): Promise<PushTicket[]>;
}

export interface ErrorReporter {
  capture(error: unknown, context?: Record<string, unknown>): void;
}

let seq = 0;
const nextId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${(++seq).toString(36)}`;

export function consoleEmailSender(log: Logger): EmailSender {
  return {
    name: 'console',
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

/** Logs pushes without delivering them. The dispatcher refuses to run with it (nothing is faked). */
export function consolePushSender(log: Logger): PushSender {
  return {
    name: 'console',
    async send(messages) {
      for (const m of messages) log.info('push.send (console)', { data: m.data });
      return messages.map(() => ({
        ok: false,
        error: 'console_provider',
        retry: true,
        invalidToken: false,
      }));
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
