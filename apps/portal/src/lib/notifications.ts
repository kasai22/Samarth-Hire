// In-app notifications inbox (pure helpers, shared by the employer portal and tests). Rows carry a
// type, ids and non-personal labels only (D-56); the text is rendered from `notifications.<type>`.
import { fmtDate, paiseToRupees } from './format';

export interface NotificationRow {
  id: string;
  type: string;
  params: Record<string, unknown>;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

const TEXT_PARAMS = ['job', 'job_title', 'order_number', 'reason', 'note', 'company_name'] as const;
const MAX_TEXT = 160;

const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const whole = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
};

/**
 * Values for the `notifications.<type>.title/body` messages. Every placeholder any template uses is
 * always present (an absent value renders as empty, never as "{job}"). Money is stored in paise
 * (`amount_paise`) or rupees (`amount`); both render as a rupee amount.
 */
export function notificationValues(params: Record<string, unknown> | null | undefined): Record<string, string | number> {
  const p = params ?? {};
  const out: Record<string, string | number> = {};
  for (const k of TEXT_PARAMS) out[k] = text(p[k]);
  if (!out.job && out.job_title) out.job = out.job_title;
  if (!out.job_title && out.job) out.job_title = out.job;
  out.amount =
    p.amount_paise !== undefined && p.amount_paise !== null
      ? paiseToRupees(whole(p.amount_paise))
      : `₹${new Intl.NumberFormat('en-IN').format(whole(p.amount))}`;
  out.count = whole(p.count);
  out.credits = whole(p.credits);
  out.date = typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(p.date) ? fmtDate(p.date) : text(p.date);
  return out;
}

/** Only links inside this app are followed: a single leading slash, no scheme, no "//host". */
export function safeNotificationLink(link: unknown): string | null {
  if (typeof link !== 'string' || link.length > 300) return null;
  if (!/^\/(?![/\\])[\w\-/.?=&%]*$/.test(link)) return null;
  return link;
}

/** Ids posted by the inbox forms: UUIDs only, at most one page of them. */
export function parseNotificationIds(values: FormDataEntryValue[], max = 50): string[] {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const ids = values.filter((v): v is string => typeof v === 'string' && uuid.test(v));
  return [...new Set(ids)].slice(0, max);
}
