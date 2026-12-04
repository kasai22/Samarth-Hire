// Job form ↔ save_job payload (pure, unit-tested). The database validates every field
// (app.job_errors, mirroring the shared job schema); this only converts form strings.
import type { JobStatus } from '@samarth/shared';
import { dbFieldMessage, formBool, formList, formText } from './forms';

export const JOB_TEXT_FIELDS = [
  'title',
  'sectorId',
  'categoryId',
  'description',
  'responsibilities',
  'qualifications',
  'employmentTypeCode',
  'salaryPeriod',
  'localityId',
  'addressText',
  'educationMinCode',
  'experienceCode',
  'shiftTiming',
  'workingHours',
  'benefitsOther',
  'applicationDeadline',
  'contactName',
  'contactPhone',
  'contactEmail',
] as const;

const MAX: Partial<Record<(typeof JOB_TEXT_FIELDS)[number], number>> = {
  description: 4000,
  responsibilities: 2000,
  qualifications: 2000,
};

const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Whole number from a form field; NaN-safe: invalid text is passed on as a string for the DB to reject. */
function numberOrNull(v: string): number | string | null {
  if (v === '') return null;
  const n = Number(v.replace(/[,\s₹]/g, ''));
  return Number.isFinite(n) ? n : v;
}

/** Indian mobile entered as 10 digits (or with +91) → E.164; anything else passes through to fail. */
export function toE164(v: string): string {
  const digits = v.replace(/[\s-]/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^(\+?91)[6-9]\d{9}$/.test(digits)) return `+91${digits.slice(-10)}`;
  return v;
}

/** save_job payload (snake_case) from the submitted form. */
export function jobPayloadFromForm(form: FormData): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  for (const k of JOB_TEXT_FIELDS) p[snake(k)] = formText(form, k, MAX[k] ?? 300);
  p.contact_phone = p.contact_phone ? toE164(p.contact_phone as string) : '';
  p.vacancies = numberOrNull(formText(form, 'vacancies', 10));
  const disclosed = formText(form, 'salaryDisclosed') !== 'false';
  p.salary_disclosed = disclosed;
  p.salary_not_disclosed_ack = !disclosed && formBool(form, 'salaryNotDisclosedAck');
  p.salary_min = disclosed ? numberOrNull(formText(form, 'salaryMin', 12)) : null;
  p.salary_max = disclosed ? numberOrNull(formText(form, 'salaryMax', 12)) : null;
  if (!disclosed) p.salary_period = '';
  p.shift_codes = formList(form, 'shiftCodes', 10);
  p.benefit_codes = formList(form, 'benefitCodes', 20);
  p.skill_codes = formList(form, 'skillCodes', 30);
  p.no_candidate_fees_confirmed = formBool(form, 'noCandidateFeesConfirmed');
  // D-98: the employer's explicit declaration that a live edit is only a minor correction.
  p.minor_correction = formBool(form, 'minorCorrection');
  return p;
}

/** Form label (employer.jobs.form.*) for each field the database can report in publish_errors. */
export const JOB_FIELD_LABEL = {
  title: 'title',
  sector_id: 'sector',
  category_id: 'category',
  description: 'description',
  responsibilities: 'responsibilities',
  qualifications: 'qualifications',
  vacancies: 'vacancies',
  employment_type_code: 'employmentType',
  salary_min: 'salaryMin',
  salary_max: 'salaryMax',
  salary_period: 'salaryPeriod',
  salary_not_disclosed_ack: 'payHiddenAck',
  locality_id: 'locality',
  address_text: 'address',
  education_min_code: 'education',
  experience_code: 'experience',
  shift_codes: 'shifts',
  shift_timing: 'shiftTiming',
  working_hours: 'workingHours',
  benefit_codes: 'benefits',
  benefits_other: 'benefitsOther',
  skill_codes: 'skills',
  application_deadline: 'deadline',
  contact_name: 'contactName',
  contact_phone: 'contactPhone',
  contact_email: 'contactEmail',
  no_candidate_fees_confirmed: 'noFees',
} as const;
export type JobFieldLabel = (typeof JOB_FIELD_LABEL)[keyof typeof JOB_FIELD_LABEL];

/** Publish checklist rows: field label + problem, unknown fields grouped under a generic label. */
export function publishChecklist(
  errors: Record<string, string>,
): { field: string; label: JobFieldLabel | 'other'; message: string }[] {
  return Object.entries(errors).map(([field, code]) => ({
    field,
    label: (JOB_FIELD_LABEL as Record<string, JobFieldLabel>)[field] ?? 'other',
    message: dbFieldMessage(code),
  }));
}

/** Employer-facing status label key and DS badge tone. */
export const JOB_STATUS_BADGE: Record<JobStatus, 'draft' | 'pending' | 'active' | 'hidden' | 'expired' | 'rejected'> = {
  draft: 'draft',
  payment_pending: 'pending',
  active: 'active',
  paused: 'hidden',
  closed: 'expired',
  expired: 'expired',
  suspended: 'rejected',
  removed: 'rejected',
};

export const JOB_LIST_TABS = ['all', 'active', 'draft', 'payment_pending', 'paused', 'closed', 'expired', 'suspended'] as const;
export type JobListTab = (typeof JOB_LIST_TABS)[number];

export function parseJobListTab(v: string | undefined): JobListTab {
  return (JOB_LIST_TABS as readonly string[]).includes(v ?? '') ? (v as JobListTab) : 'all';
}

export const CLOSE_REASONS = ['filled', 'not_needed', 'duplicate', 'other'] as const;

const camel = (k: string) => k.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());

/** Locked database columns (employer_job.locked_fields) → form field names. */
export function lockedFormFields(columns: readonly string[]): string[] {
  return columns.map(camel);
}

/** Saved job (snake_case row) → form defaults (camelCase). Phone is shown as 10 digits. */
export function jobFormDefaults(job: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(job)) out[camel(k)] = v;
  if (typeof out.contactPhone === 'string') out.contactPhone = out.contactPhone.replace(/^\+91/, '');
  return out;
}

export const JOBS_PAGE_SIZE = 20;

/** Page number from the query string (1-based, clamped). */
export function parsePage(v: string | undefined): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}
