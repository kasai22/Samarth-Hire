/**
 * Live job edits (D-98). Mirrors `app.job_edit_field_class` and `app.is_minor_text_edit` in SQL
 * (parity-tested). The database is the authority; the portal uses these copies to explain, before
 * saving, whether a change can go live at once.
 *
 * The minor-correction check is a deterministic guard, not a classifier: it only decides whether an
 * edit the employer *declared* minor may skip review. Everything else goes to a person (D-98).
 */

/** How a changed field of a live job is handled. */
export type JobEditClass = 'immediate' | 'minor_eligible' | 'material';

/** Applied at once: operational values that do not change what the job is. */
export const JOB_EDIT_IMMEDIATE = [
  'vacancies',
  'application_deadline',
  'no_candidate_fees_confirmed',
] as const;

/** Free text where a confirmed spelling, punctuation, grammar or formatting fix may skip review. */
export const JOB_EDIT_MINOR_ELIGIBLE = [
  'title',
  'description',
  'responsibilities',
  'qualifications',
  'shift_timing',
  'working_hours',
  'benefits_other',
] as const;

/** Always reviewed: classification, pay, eligibility, conditions, address and contact details. */
export const JOB_EDIT_MATERIAL = [
  'sector_id',
  'category_id',
  'employment_type_code',
  'salary_disclosed',
  'salary_not_disclosed_ack',
  'salary_min',
  'salary_max',
  'salary_period',
  'locality_id',
  'address_text',
  'education_min_code',
  'experience_code',
  'shift_codes',
  'benefit_codes',
  'skill_codes',
  'contact_name',
  'contact_phone',
  'contact_email',
] as const;

/** A pending change to these pauses an active listing until it is approved. */
export const JOB_EDIT_ADDRESS_FIELDS = ['locality_id', 'address_text'] as const;

export function jobEditClass(field: string): JobEditClass | null {
  if ((JOB_EDIT_IMMEDIATE as readonly string[]).includes(field)) return 'immediate';
  if ((JOB_EDIT_MINOR_ELIGIBLE as readonly string[]).includes(field)) return 'minor_eligible';
  if ((JOB_EDIT_MATERIAL as readonly string[]).includes(field)) return 'material';
  return null;
}

// Same character set as the SQL regular expression (ASCII punctuation and symbols, curly quotes,
// dashes, ellipsis and the Devanagari/Telugu danda).
const PUNCT = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~‘’“”–—…।॥]/g;

/** Lower case, punctuation as spaces, whitespace and line breaks collapsed. */
export function normalizeEditText(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(PUNCT, ' ').replace(/\s+/g, ' ').trim();
}

/** Words whose addition or removal flips meaning ("n't" becomes the token "t"). */
const NEGATIONS = new Set([
  'no',
  'not',
  'never',
  'without',
  'nor',
  'none',
  'cannot',
  't',
  'కాదు',
  'లేదు',
  'వద్దు',
  'లేని',
  'కాని',
]);

/** Grammar words that may be added or dropped in a correction (no modals, no and/or). */
const FUNCTION_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'with',
  'by',
  'from',
  'as',
  'it',
  'this',
  'that',
  'its',
  'has',
  'have',
  'had',
]);

/** Edit distance over code points. */
export function levenshtein(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[y.length]!;
}

/** A misspelling of the same word: distance at most a third of the longer word (at least 1). */
export function isTypoPair(a: string, b: string): boolean {
  const longer = Math.max(Array.from(a).length, Array.from(b).length);
  return levenshtein(a, b) <= Math.max(1, Math.floor(longer / 3));
}

/** Words of `a` that are not matched by a word of `b` (multiset difference, in order). */
function unmatched(a: string[], b: string[]): string[] {
  const pool = new Map<string, number>();
  for (const w of b) pool.set(w, (pool.get(w) ?? 0) + 1);
  const out: string[] = [];
  for (const w of a) {
    const n = pool.get(w) ?? 0;
    if (n > 0) pool.set(w, n - 1);
    else out.push(w);
  }
  return out;
}

const count = (ws: string[], set: Set<string>) => ws.filter((w) => set.has(w)).length;
const digitRuns = (s: string) => (s.match(/[0-9]+/g) ?? []).join(',');

/**
 * Whether `next` corrects `prev` without changing its meaning: case, punctuation, whitespace, line
 * breaks, misspelt words and grammar words only. Numbers, negations and content words must stay.
 */
export function isMinorTextEdit(
  prev: string | null | undefined,
  next: string | null | undefined,
): boolean {
  const a0 = prev ?? '';
  const b0 = next ?? '';
  if (a0 === b0) return true;
  const a = normalizeEditText(a0);
  const b = normalizeEditText(b0);
  if (a === '' || b === '') return false;
  if (a === b) return true;
  if (digitRuns(a) !== digitRuns(b)) return false;
  const wa = a.split(' ');
  const wb = b.split(' ');
  for (const n of NEGATIONS) {
    if (count(wa, new Set([n])) !== count(wb, new Set([n]))) return false;
  }
  const lenA = Array.from(a).length;
  if (Math.abs(Array.from(b).length - lenA) > Math.max(10, Math.floor(lenA * 0.15))) return false;
  const removed = unmatched(wa, wb);
  const added = unmatched(wb, wa);
  if (Math.max(removed.length, added.length) > Math.max(2, Math.floor(wa.length * 0.15)))
    return false;
  const removedContent = removed.filter((w) => !FUNCTION_WORDS.has(w));
  const used = new Array<boolean>(removedContent.length).fill(false);
  for (const w of added) {
    if (FUNCTION_WORDS.has(w)) continue;
    const i = removedContent.findIndex((r, k) => !used[k] && isTypoPair(r, w));
    if (i < 0) return false;
    used[i] = true;
  }
  return used.every(Boolean);
}
