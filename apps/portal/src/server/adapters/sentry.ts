import 'server-only';
// Error reporting to a Sentry-compatible endpoint (ERROR_REPORTER=sentry) through the HTTP envelope
// API, without the SDK. Every message, stack and context value passes through the same redaction as
// the logs (no OTPs, tokens, phone numbers, emails or names), request bodies and headers are never
// sent, and at most 30 events a minute leave the server. Sending never throws.
import { randomUUID } from 'node:crypto';
import { redact, redactString } from '@/lib/redact';
import type { Logger } from '../logger';
import type { ErrorReporter } from './messaging';

export interface SentryDsn {
  key: string;
  envelopeUrl: string;
}

export function parseSentryDsn(dsn: string): SentryDsn | null {
  const m = /^https:\/\/([0-9a-f]+)@([^/]+)\/(\d+)$/.exec(dsn);
  return m ? { key: m[1]!, envelopeUrl: `https://${m[2]}/api/${m[3]}/envelope/` } : null;
}

export interface SentryEvent {
  event_id: string;
  timestamp: number;
  platform: 'node';
  level: 'error';
  environment: string;
  logger: string;
  exception: { values: { type: string; value: string; stacktrace?: { frames: { filename: string; function: string; lineno?: number }[] } }[] };
  tags: Record<string, string>;
  extra: Record<string, unknown>;
}

const FRAME = /at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/;

/** The event that would be sent: redacted, size-capped, with stack frames but no source or locals. */
export function buildSentryEvent(error: unknown, context: Record<string, unknown> | undefined, environment: string): SentryEvent {
  const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'Non-error thrown');
  const frames = (e.stack ?? '')
    .split('\n')
    .slice(1, 40)
    .map((l) => FRAME.exec(l.trim()))
    .filter((m): m is RegExpExecArray => Boolean(m))
    .map((m) => ({ function: m[1] ?? '?', filename: redactString(m[2]!).replace(/^.*[\/](?=(src|app|node_modules)[\/])/, ''), lineno: Number(m[3]) }))
    .reverse();
  const ctx = (redact(context ?? {}) ?? {}) as Record<string, unknown>;
  const tags: Record<string, string> = {};
  for (const k of ['route', 'method', 'routeType', 'job', 'adapter']) {
    if (typeof ctx[k] === 'string') tags[k] = (ctx[k] as string).slice(0, 200);
  }
  return {
    event_id: randomUUID().replace(/-/g, ''),
    timestamp: Date.now() / 1000,
    platform: 'node',
    level: 'error',
    environment,
    logger: 'samarth-portal',
    exception: { values: [{ type: e.name.slice(0, 100), value: redactString(e.message).slice(0, 1000), ...(frames.length ? { stacktrace: { frames } } : {}) }] },
    tags,
    extra: JSON.stringify(ctx).length <= 8000 ? ctx : { truncated: true },
  };
}

export interface SentryOptions {
  dsn: string;
  environment: string;
  log: Logger;
  fetchImpl?: typeof fetch;
  perMinute?: number;
  now?: () => number;
}

export function sentryErrorReporter(o: SentryOptions): ErrorReporter {
  const dsn = parseSentryDsn(o.dsn);
  const fetchImpl = o.fetchImpl ?? fetch;
  const now = o.now ?? Date.now;
  const limit = o.perMinute ?? 30;
  let windowStart = 0;
  let sent = 0;
  return {
    name: 'sentry',
    capture(error, context) {
      // The local log always gets the (redacted) error, whatever happens upstream.
      o.log.error('error.captured', { error, ...context });
      if (!dsn) return;
      const t = now();
      if (t - windowStart > 60_000) {
        windowStart = t;
        sent = 0;
      }
      if (++sent > limit) return;
      const event = buildSentryEvent(error, context, o.environment);
      const envelope = [
        JSON.stringify({ event_id: event.event_id, sent_at: new Date(t).toISOString() }),
        JSON.stringify({ type: 'event' }),
        JSON.stringify(event),
      ].join('\n');
      void fetchImpl(dsn.envelopeUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-sentry-envelope',
          'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${dsn.key}, sentry_client=samarth-portal/1.0`,
        },
        body: envelope,
        signal: AbortSignal.timeout(5_000),
      })
        .then((r) => {
          if (!r.ok) o.log.warn('error.report_failed', { status: r.status });
        })
        .catch(() => o.log.warn('error.report_failed', { status: 0 }));
    },
  };
}
