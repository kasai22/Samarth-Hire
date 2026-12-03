// Small, pure formatting helpers (unit-tested in format.test.ts). Western digits in both languages (DS).

/** "DD/MM/YYYY" → "YYYY-MM-DD" when it is a real calendar date, else null. */
export function parseDisplayDate(v: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d)
    return null;
  return date.toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" → "DD/MM/YYYY" (empty for null). */
export function toDisplayDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** A timestamp as DD/MM/YYYY in the device's time zone (a 23:30 IST request shows that day). */
export function timestampToDisplayDate(ts: string): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** "+919876543210" → "+91 98765 43210". */
export function formatPhone(e164: string): string {
  const d = e164.replace(/^\+91/, '');
  return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
}

/** Bytes → "820 KB" / "1.4 MB". */
export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** ₹ amount with Indian digit grouping: 15000 → "₹15,000". */
export function formatRupees(n: number): string {
  return `₹${new Intl.NumberFormat('en-IN').format(n)}`;
}
