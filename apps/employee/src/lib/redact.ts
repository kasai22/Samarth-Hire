// Redaction for crash reports (PRD §20; privacy notice: error reports carry no personal data).
// Same rules as the portal's apps/portal/src/lib/redact.ts, plus two the app needs: UPI IDs (Rewards
// payouts) and 6-digit numbers (OTPs; PIN codes are removed too, which is acceptable).

const SENSITIVE_KEY =
  /pass(word)?|otp|token|secret|authori[sz]ation|cookie|session|api[-_]?key|signature|phone|mobile|email|full_?name|^name$|address|^cv|resume|gstin|card|upi|vpa|ifsc/i;

const PATTERNS: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/[\w.-]{2,}@[a-z][a-z0-9]{1,63}\b/gi, '[upi]'],
  [/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[phone]'],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]'],
  [/\b(?:rzp|sk|pk)_(?:test|live)_\w+/g, '[key]'],
  [/\bsb_(?:publishable|secret)_\w+/g, '[key]'],
  [/\b\d{6}\b/g, '[number]'],
];

export const REDACTED = '[REDACTED]';

export function redactString(s: string): string {
  return PATTERNS.reduce((acc, [re, rep]) => acc.replace(re, rep), s);
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[depth]';
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Error) return { name: value.name, message: redactString(value.message) };
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SENSITIVE_KEY.test(k) ? REDACTED : redact(v, depth + 1),
      ]),
    );
  }
  return value;
}
