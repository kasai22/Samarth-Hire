// Display formatting (pure). Dates and times are shown in India time; numbers use Indian grouping
// and Western digits in both languages (DS).
const dateFmt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const numberFmt = new Intl.NumberFormat('en-IN');

export const fmtDate = (iso: string | null | undefined): string =>
  iso ? dateFmt.format(new Date(iso)) : '—';
export const fmtDateTime = (iso: string | null | undefined): string =>
  iso ? dateTimeFmt.format(new Date(iso)) : '—';
export const fmtNumber = (n: number | null | undefined): string =>
  n == null ? '—' : numberFmt.format(n);

/** Percentage with one decimal, or an em dash when the denominator is zero. */
export function fmtPercent(part: number, whole: number): string {
  if (!whole) return '—';
  return `${(Math.round((part / whole) * 1000) / 10).toFixed(1)}%`;
}

/** Today in India as YYYY-MM-DD. */
export function todayInIndia(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

/** Paise → "₹399" or "₹470.82" (Indian digit grouping). */
export function paiseToRupees(paise: number | string | null | undefined): string {
  const n = Number(paise ?? 0) / 100;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}
