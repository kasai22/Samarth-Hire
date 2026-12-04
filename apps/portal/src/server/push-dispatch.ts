// Push dispatcher (S8, D-75): claims queued push rows, renders each in the recipient's language
// from the shared i18n catalogue, sends one message per active device and records the outcome.
// Rows for people with no active device are skipped (the in-app notification remains).
import { createTranslator } from 'use-intl/core';
import { getMessages, isLocale, type Locale } from '@samarth/i18n';
import type { PushMessage, PushSender } from './adapters/messaging';

export interface ClaimedPush {
  id: string;
  template: string;
  params: Record<string, unknown>;
  language: string;
  tokens: string[];
}
export interface PushResult {
  id: string;
  status: 'sent' | 'skipped' | 'failed';
  error?: string;
  retry?: boolean;
  invalid_tokens?: string[];
}
export interface OutboxStore {
  claim(limit: number): Promise<ClaimedPush[]>;
  complete(results: PushResult[]): Promise<void>;
}

const rupees = (n: unknown) => `₹${new Intl.NumberFormat('en-IN').format(Number(n) || 0)}`;

/** Text for one notification. Only whitelisted, non-personal params reach the message. */
export function renderPush(
  template: string,
  params: Record<string, unknown>,
  language: string,
): { title: string; body: string } | null {
  const locale: Locale = isLocale(language) ? language : 'en';
  const messages = getMessages(locale);
  if (!Object.hasOwn(messages.notifications, template)) return null;
  const t = createTranslator({ locale, messages, namespace: 'notifications' }) as unknown as (
    key: string,
    values: Record<string, string | number>,
  ) => string;
  const values = {
    job: typeof params.job === 'string' ? params.job.slice(0, 80) : '',
    amount: rupees(params.amount),
    count: Number(params.count) || 0,
  };
  return { title: t(`${template}.title`, values), body: t(`${template}.body`, values) };
}

/** In-app links the app accepts; anything else is dropped from the payload. */
const LINK = /^\/(application\/[0-9a-f-]{36}|rewards|jobs|notifications)$/;

export async function dispatchPush(
  store: OutboxStore,
  sender: PushSender,
  limit = 200,
): Promise<{ claimed: number; sent: number; skipped: number; failed: number }> {
  const rows = await store.claim(limit);
  const results: PushResult[] = [];
  const messages: PushMessage[] = [];
  const owners: { row: ClaimedPush; token: string }[] = [];

  for (const row of rows) {
    const text = renderPush(row.template, row.params, row.language);
    if (!text) {
      results.push({ id: row.id, status: 'failed', error: 'unknown_template', retry: false });
      continue;
    }
    if (!row.tokens.length) {
      results.push({ id: row.id, status: 'skipped', error: 'no_device' });
      continue;
    }
    const link =
      typeof row.params.link === 'string' && LINK.test(row.params.link)
        ? row.params.link
        : '/notifications';
    const data = { notification_id: String(row.params.notification_id ?? ''), link };
    for (const token of row.tokens) {
      messages.push({ to: token, ...text, data });
      owners.push({ row, token });
    }
  }

  const tickets = messages.length ? await sender.send(messages) : [];
  const byRow = new Map<
    string,
    { ok: number; retry: boolean; errors: string[]; invalid: string[] }
  >();
  tickets.forEach((ticket, i) => {
    const { row, token } = owners[i]!;
    const acc = byRow.get(row.id) ?? { ok: 0, retry: false, errors: [], invalid: [] };
    if (ticket.ok) acc.ok += 1;
    else {
      acc.errors.push(ticket.error);
      acc.retry ||= ticket.retry;
      if (ticket.invalidToken) acc.invalid.push(token);
    }
    byRow.set(row.id, acc);
  });
  for (const [id, acc] of byRow) {
    // Delivered to at least one device = sent. Otherwise retry only transient failures.
    results.push(
      acc.ok > 0
        ? { id, status: 'sent', invalid_tokens: acc.invalid }
        : {
            id,
            status: 'failed',
            error: [...new Set(acc.errors)].join(',').slice(0, 300),
            retry: acc.retry,
            invalid_tokens: acc.invalid,
          },
    );
  }
  if (results.length) await store.complete(results);
  return {
    claimed: rows.length,
    sent: results.filter((r) => r.status === 'sent').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}
