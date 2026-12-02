import { z } from 'zod';

/**
 * Validation messages are i18n keys (packages/i18n `validation.*`), never English text,
 * so the same schema renders correct copy in English and Telugu.
 */
export const msg = {
  required: 'validation.required',
  tooLong: 'validation.tooLong',
  tooShort: 'validation.tooShort',
  invalidMobile: 'validation.invalidMobile',
  invalidEmail: 'validation.invalidEmail',
  weakPassword: 'validation.weakPassword',
  invalidOption: 'validation.invalidOption',
  positiveInteger: 'validation.positiveInteger',
  salaryRange: 'validation.salaryRange',
  salaryRequired: 'validation.salaryRequired',
  deadlinePast: 'validation.deadlinePast',
  invalidDate: 'validation.invalidDate',
  pincode: 'validation.pincode',
  atLeastOne: 'validation.atLeastOne',
  fileType: 'validation.fileType',
  fileSize: 'validation.fileSize',
  prohibitedContent: 'validation.prohibitedContent',
  noteRequired: 'validation.noteRequired',
} as const;

/** Trimmed text that rejects blank-only input (PRD §7.1). */
export const nonBlankText = (max: number, min = 1) =>
  z
    .string({ error: msg.required })
    .trim()
    .min(min, { error: min === 1 ? msg.required : msg.tooShort })
    .max(max, { error: msg.tooLong });

export const uuid = z.uuid({ error: msg.invalidOption });
export const code = z
  .string()
  .trim()
  .min(1, { error: msg.required })
  .max(64)
  .regex(/^[a-z0-9_]+$/, { error: msg.invalidOption });

/** Indian mobile: 10 digits starting 6–9, optional +91/91/0 prefix and spaces/dashes. Output: E.164 (+91XXXXXXXXXX). */
export function normalizeIndianMobile(input: string): string | null {
  const digits = input
    .replace(/[\s-]/g, '')
    .replace(/^\+?91(?=\d{10}$)/, '')
    .replace(/^0(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

export const indianMobile = z.string({ error: msg.required }).transform((v, ctx) => {
  const n = normalizeIndianMobile(v);
  if (!n) {
    ctx.addIssue({ code: 'custom', message: msg.invalidMobile });
    return z.NEVER;
  }
  return n;
});

export const email = z
  .string({ error: msg.required })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: msg.invalidEmail }).max(254));

/** Employer password policy (ARCHITECTURE §6): ≥10 chars, at least one letter and one digit. */
export const password = z
  .string({ error: msg.required })
  .min(10, { error: msg.weakPassword })
  .max(128, { error: msg.tooLong })
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), { error: msg.weakPassword });

export const pincode = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, { error: msg.pincode });

/** YYYY-MM-DD calendar date. */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: msg.invalidDate });

/** Today's date in Asia/Kolkata as YYYY-MM-DD. */
export function todayIst(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}
