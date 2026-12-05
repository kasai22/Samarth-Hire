// Pure helpers for the employer dashboard and analytics (E3/E7). "Not available" (null: the role
// may not see it, or it was not tracked) is kept apart from zero and from "no data yet".

export type Metric = { kind: 'unavailable' } | { kind: 'empty' } | { kind: 'value'; value: number };

/** A share of a whole: unavailable when either is null, empty when there is nothing to divide. */
export function rate(part: number | null | undefined, whole: number | null | undefined): Metric {
  if (part === null || part === undefined || whole === null || whole === undefined) return { kind: 'unavailable' };
  if (whole <= 0) return { kind: 'empty' };
  return { kind: 'value', value: Math.round((Math.min(part, whole) / whole) * 1000) / 10 };
}

/** Hours as the reader would say them: "45 min", "6.5 h", "3.2 days". */
export function durationParts(hours: number): { unit: 'minutes' | 'hours' | 'days'; value: number } {
  if (hours < 1) return { unit: 'minutes', value: Math.max(1, Math.round(hours * 60)) };
  if (hours < 48) return { unit: 'hours', value: Math.round(hours * 10) / 10 };
  return { unit: 'days', value: Math.round((hours / 24) * 10) / 10 };
}

/** Bar lengths as percentages of the largest value (0 when everything is 0). */
export function barPercents(values: readonly (number | null)[]): number[] {
  const max = Math.max(0, ...values.map((v) => v ?? 0));
  return values.map((v) => (max > 0 && v ? Math.max(1, Math.round((v / max) * 100)) : 0));
}

/** "2026-11" → a short month label in India English, e.g. "Nov 2026". */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}
