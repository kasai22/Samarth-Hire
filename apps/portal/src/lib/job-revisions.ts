// Live job edit moderation (D-98): pure helpers for the employer and admin screens (unit-tested).
// The database decides what is minor, pending, approved or rejected; these only shape the display.
import { JOB_FIELD_LABEL, type JobFieldLabel } from './job-form';

export type RevisionStatus =
  | 'pending'
  | 'clarification_requested'
  | 'approved'
  | 'rejected'
  | 'withdrawn'
  | 'superseded'
  | 'applied';

export interface JobRevision {
  id: string;
  job_id: string;
  classification: 'minor' | 'material';
  status: RevisionStatus;
  changes: Record<string, { old: unknown; new: unknown }>;
  fields: string[];
  base_version: number;
  applied_version: number | null;
  minor_confirmed: boolean;
  paused_listing: boolean;
  submitted_at: string;
  submitted_by_name: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  clarification_note: string | null;
}

export interface JobRevisions {
  open: JobRevision | null;
  history: JobRevision[];
  can_withdraw: boolean;
}

export const REVISION_STATUS_BADGE: Record<
  RevisionStatus,
  'pending' | 'active' | 'rejected' | 'hidden' | 'expired'
> = {
  pending: 'pending',
  clarification_requested: 'pending',
  approved: 'active',
  applied: 'active',
  rejected: 'rejected',
  withdrawn: 'hidden',
  superseded: 'expired',
};

/** Form label (employer.jobs.form.*) for a changed field. */
export function revisionFieldLabel(field: string): JobFieldLabel | 'pay' | 'other' {
  if (field === 'salary_disclosed') return 'pay';
  return (JOB_FIELD_LABEL as Record<string, JobFieldLabel>)[field] ?? 'other';
}

/** Fields whose values are reference ids or taxonomy codes, resolved to labels by the caller. */
export const CODED_FIELDS = new Set([
  'sector_id',
  'category_id',
  'locality_id',
  'employment_type_code',
  'education_min_code',
  'experience_code',
  'shift_codes',
  'benefit_codes',
  'skill_codes',
  'salary_period',
]);

/**
 * A changed value as text. `resolve` turns an id or code of a coded field into its label;
 * `yesNo` names booleans in the user's language.
 */
export function displayChangeValue(
  field: string,
  value: unknown,
  resolve: (field: string, code: string) => string,
  yesNo: (v: boolean) => string,
): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) {
    if (value.length === 0) return '—';
    return value
      .map((v) => (CODED_FIELDS.has(field) ? resolve(field, String(v)) : String(v)))
      .join(', ');
  }
  if (typeof value === 'boolean') return yesNo(value);
  if (typeof value === 'number') return new Intl.NumberFormat('en-IN').format(value);
  const s = String(value);
  return CODED_FIELDS.has(field) ? resolve(field, s) : s;
}

/**
 * The job as the employer last proposed it, for the edit form while a revision is open. Fields
 * locked since (D-16) keep their live value: a locked field can no longer change.
 */
export function withProposal<T extends Record<string, unknown>>(
  job: T,
  open: JobRevision | null,
  locked: readonly string[] = [],
): T {
  if (!open) return job;
  const out: Record<string, unknown> = { ...job };
  for (const [k, v] of Object.entries(open.changes)) if (!locked.includes(k)) out[k] = v.new;
  return out as T;
}

/** The latest decided material revision, if it is newer than any open one (rejection notice). */
export function latestDecision(rev: JobRevisions): JobRevision | null {
  const decided = rev.history.find((r) => r.classification === 'material');
  return decided && (decided.status === 'rejected' || decided.status === 'approved') && !rev.open
    ? decided
    : null;
}

const REVIEW_ERRORS: Record<string, string> = {
  conflict: 'admin.jobEdits.errors.conflict',
  locked: 'admin.jobEdits.errors.locked',
  invalid: 'admin.jobEdits.errors.invalid',
  job_not_live: 'admin.jobEdits.errors.jobNotLive',
  already_decided: 'admin.jobEdits.errors.alreadyDecided',
  not_found: 'admin.jobEdits.errors.notFound',
};

export const reviewErrorKey = (code?: string): string =>
  (code && REVIEW_ERRORS[code]) || 'errors.unknown';

export const ADMIN_REVISION_FILTERS = ['open', 'minor', 'decided'] as const;
export type AdminRevisionFilter = (typeof ADMIN_REVISION_FILTERS)[number];
export const isRevisionFilter = (v: unknown): v is AdminRevisionFilter =>
  typeof v === 'string' && (ADMIN_REVISION_FILTERS as readonly string[]).includes(v);
