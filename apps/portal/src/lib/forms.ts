// Form plumbing shared by server actions and client forms. Pure (no Next.js imports) so it can be
// unit-tested. Every message is an i18n key, never English text.
import type { ZodError } from 'zod';

export type FieldErrors = Record<string, string>;

export type FormState =
  | { status: 'idle' }
  | { status: 'error'; error?: string; fields?: FieldErrors; values?: Record<string, string> }
  | { status: 'success'; message?: string; data?: Record<string, string> }
  // The browser must navigate to `to` (a same-host path). Admin-host server actions use this
  // instead of redirect(): see lib/action-navigation.ts.
  | { status: 'redirect'; to: string };

export const IDLE: FormState = { status: 'idle' };

/** Trimmed string value of a form field ('' when missing or not text), capped at `max`. */
export function formText(form: FormData, key: string, max = 4000): string {
  const v = form.get(key);
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/** All text values of a multi-value field (checkbox groups, multi-selects). */
export function formList(form: FormData, key: string, max = 50): string[] {
  return form
    .getAll(key)
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    .map((v) => v.trim())
    .slice(0, max);
}

export function formBool(form: FormData, key: string): boolean {
  const v = form.get(key);
  return v === 'on' || v === 'true' || v === '1';
}

/** Echo of the submitted text values so a failed form keeps what the user typed (never passwords). */
export function echoValues(form: FormData, omit: readonly string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    if (typeof v !== 'string' || omit.includes(k) || k.startsWith('$ACTION')) continue;
    out[k] = out[k] ? `${out[k]},${v}` : v;
  }
  return out;
}

/** First i18n message key per field from a zod error (`path[0]` is the field name). */
export function zodFieldErrors(error: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '_form');
    if (!out[field]) {
      out[field] = issue.message.startsWith('validation.') ? issue.message : 'validation.invalidOption';
    }
  }
  return out;
}

const DB_FIELD_CODES: Record<string, string> = {
  required: 'validation.required',
  invalid: 'validation.invalidOption',
  too_long: 'validation.tooLong',
  too_short: 'validation.tooShort',
  launch_area: 'validation.launchArea',
  range: 'validation.outOfRange',
  past: 'validation.deadlinePast',
  prohibited: 'validation.prohibitedContent',
  category_sector: 'validation.categorySector',
  salary_required: 'validation.salaryRequired',
  salary_range: 'validation.salaryRange',
  confirm: 'validation.confirmRequired',
  locked: 'validation.lockedAfterApplications',
  extend_only: 'validation.deadlineExtendOnly',
  not_minor: 'validation.notMinorCorrection',
  featured_active: 'validation.deadlineFeaturedActive',
};

/** i18n key for one database field error code. */
export const dbFieldMessage = (code: string): string => DB_FIELD_CODES[code] ?? 'validation.invalidOption';

const snakeToCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** Maps database field errors ({contact_phone: 'invalid'}) to form field errors ({contactPhone: key}). */
export function dbFieldErrors(fields: Record<string, string> | undefined): FieldErrors {
  const out: FieldErrors = {};
  for (const [k, code] of Object.entries(fields ?? {})) {
    out[snakeToCamel(k)] = dbFieldMessage(code);
  }
  return out;
}

/**
 * A same-site path to continue to after sign-in or an email link. Anything that could leave the
 * site (absolute URLs, `//host`, backslashes) falls back.
 */
export function safeNext(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return fallback;
  if (/[\r\n]/.test(next)) return fallback;
  return next;
}
