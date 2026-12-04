// Admin price list helpers (pure, unit-tested). Money is integer paise (D-57); GST is basis points.

/** "399", "399.5", "1,499.00" → paise; anything else → null. */
export function rupeesToPaise(v: string): number | null {
  const s = v.replace(/[,\s₹]/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const [r, p = ''] = s.split('.');
  return Number(r) * 100 + Number((p + '00').slice(0, 2));
}

/** "18", "18.5" (%) → basis points; anything else → null. */
export function percentToBps(v: string): number | null {
  const s = v.trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ''] = s.split('.');
  return Number(w) * 100 + Number((f + '00').slice(0, 2));
}

/** Whole number of days/credits; empty → undefined (not changed); invalid → NaN (rejected). */
export function wholeOrUndefined(v: string): number | undefined {
  if (v.trim() === '') return undefined;
  return /^\d{1,5}$/.test(v.trim()) ? Number(v.trim()) : Number.NaN;
}

export const paiseToRupeesInput = (paise: number): string =>
  paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);

const PACKAGE_FIELD: Record<string, string> = {
  price_paise: 'price',
  tax_rate_bps: 'gst',
  validity_days: 'validityDays',
  featured_days: 'featuredDays',
  credits: 'credits',
  credit_validity_days: 'creditValidityDays',
  name_en: 'nameEn',
  name_te: 'nameTe',
  description_en: 'descriptionEn',
  description_te: 'descriptionTe',
  is_purchasable: 'isPurchasable',
  reason: 'reason',
};

const PACKAGE_CODE: Record<string, string> = {
  required: 'validation.required',
  invalid: 'validation.invalidOption',
  range: 'validation.outOfRange',
  too_short: 'validation.tooShort',
  too_long: 'validation.tooLong',
  not_allowed: 'admin.packages.errors.notAllowed',
  inactive: 'admin.packages.errors.inactive',
};

/** Database field errors → form field errors. */
export function packageFieldErrors(fields: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, code] of Object.entries(fields ?? {})) {
    out[PACKAGE_FIELD[k] ?? k] = PACKAGE_CODE[code] ?? 'validation.invalidOption';
  }
  return out;
}

/** "30, 7" → [30, 7] (1–3 distinct whole days, 1–90, largest first); anything else → null. */
export function parseReminderDays(v: string): number[] | null {
  const parts = v.split(/[,\s]+/).filter(Boolean);
  if (parts.length < 1 || parts.length > 3 || parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  const days = [...new Set(parts.map(Number))].sort((a, b) => b - a);
  return days.every((d) => d >= 1 && d <= 90) ? days : null;
}

/** Whole months 1–60, or null. */
export function parseExpiryMonths(v: string): number | null {
  const s = v.trim();
  if (!/^\d{1,2}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 && n <= 60 ? n : null;
}
