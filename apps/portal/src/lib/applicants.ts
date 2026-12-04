// Employer applicant tracking (E6, brief §9): pure helpers for filters, the status menu, interview
// input and error messages. Unit-tested. The database re-checks everything (RPCs + RLS).
import {
  allowedNextStatuses,
  APPLICATION_STATUSES,
  INTERVIEW_KINDS,
  type ApplicationStatus,
  type InterviewKind,
} from '@samarth/shared';
import { formText } from './forms';

export const APPLICANTS_PAGE_SIZE = 25;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[a-z0-9_]{1,40}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isStatus = (v: unknown): v is ApplicationStatus =>
  typeof v === 'string' && (APPLICATION_STATUSES as readonly string[]).includes(v);
const validDate = (v: string | undefined): string | undefined => {
  if (!v || !DATE.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v;
};

export interface ApplicantFilters {
  job?: string;
  status?: ApplicationStatus;
  education?: string;
  experience?: string;
  skill?: string;
  q?: string;
  from?: string;
  to?: string;
  page: number;
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** Filters from the URL; anything malformed is dropped rather than sent to the database. */
export function parseApplicantFilters(sp: Params): ApplicantFilters {
  const page = Number.parseInt(one(sp.page) ?? '1', 10);
  const code = (v: string | undefined) => (v && CODE.test(v) ? v : undefined);
  return {
    job: isUuid(one(sp.job)) ? one(sp.job) : undefined,
    status: isStatus(one(sp.status)) ? (one(sp.status) as ApplicationStatus) : undefined,
    education: code(one(sp.education)),
    experience: code(one(sp.experience)),
    skill: code(one(sp.skill)),
    q: one(sp.q)?.slice(0, 100),
    from: validDate(one(sp.from)),
    to: validDate(one(sp.to)),
    page: Number.isFinite(page) && page > 0 && page < 10_000 ? page : 1,
  };
}

/** The employer_applicants RPC payload for these filters. */
export function applicantsRpcFilters(f: ApplicantFilters, pageSize = APPLICANTS_PAGE_SIZE) {
  return {
    job_id: f.job ?? null,
    status: f.status ? [f.status] : [],
    education: f.education ?? null,
    experience: f.experience ?? null,
    skill: f.skill ?? null,
    q: f.q ?? null,
    from: f.from ?? null,
    to: f.to ?? null,
    limit: pageSize,
    offset: (f.page - 1) * pageSize,
  };
}

/** /applicants URL with the given filters (unset values are left out). */
export function applicantsHref(f: Partial<ApplicantFilters>): string {
  const p = new URLSearchParams();
  for (const k of ['job', 'status', 'education', 'experience', 'skill', 'q', 'from', 'to'] as const) {
    const v = f[k];
    if (v) p.set(k, v);
  }
  if (f.page && f.page > 1) p.set('page', String(f.page));
  const s = p.toString();
  return s ? `/applicants?${s}` : '/applicants';
}

export const hasActiveFilters = (f: ApplicantFilters): boolean =>
  Boolean(f.job || f.status || f.education || f.experience || f.skill || f.q || f.from || f.to);

/** DS status badge tone for each application status (text is always shown too). */
export const APPLICATION_STATUS_BADGE = {
  applied: 'applied',
  shortlisted: 'shortlisted',
  contacted: 'contacted',
  interview_scheduled: 'interview',
  selected: 'selected',
  rejected: 'rejected',
} as const satisfies Record<ApplicationStatus, string>;

/**
 * Statuses the status menu offers. Standard moves come from the shared state machine (the same
 * table the database enforces). Interview Scheduled is reached by scheduling an interview.
 * Corrections (any other status) are offered only to roles with applications.correct.
 */
export function statusChoices(
  from: ApplicationStatus,
  canCorrect: boolean,
): { standard: ApplicationStatus[]; corrections: ApplicationStatus[] } {
  const standard = allowedNextStatuses(from).filter((s) => s !== 'interview_scheduled');
  const corrections = canCorrect
    ? APPLICATION_STATUSES.filter(
        (s) => s !== from && s !== 'interview_scheduled' && !allowedNextStatuses(from).includes(s),
      )
    : [];
  return { standard, corrections };
}

/** Whether moving to `to` would be a correction (note required). */
export const isCorrectionMove = (from: ApplicationStatus, to: ApplicationStatus): boolean =>
  from !== to && !allowedNextStatuses(from).includes(to);

const IST_OFFSET_MINUTES = 330;

/**
 * A datetime-local value (India time, no zone, e.g. 2026-12-08T10:30) as an ISO instant with the
 * +05:30 offset, or null when malformed.
 */
export function indiaLocalToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  const utc = Date.UTC(y, mo - 1, d, h, mi) - IST_OFFSET_MINUTES * 60_000;
  const check = new Date(utc + IST_OFFSET_MINUTES * 60_000);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  if (h > 23 || mi > 59) return null;
  return new Date(utc).toISOString();
}

/** An instant as a datetime-local value in India time (for form defaults). */
export function isoToIndiaLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  return new Date(t + IST_OFFSET_MINUTES * 60_000).toISOString().slice(0, 16);
}

const isKind = (v: string): v is InterviewKind => (INTERVIEW_KINDS as readonly string[]).includes(v);

/** schedule_interview / reschedule_interview payload from the interview form. */
export function interviewPayloadFromForm(form: FormData) {
  const kind = formText(form, 'kind', 20);
  const local = formText(form, 'startsAt', 20);
  return {
    kind: isKind(kind) ? kind : kind || null,
    // Malformed input is passed as-is so the database reports it on the field.
    starts_at: local ? (indiaLocalToIso(local) ?? local) : null,
    duration_minutes: formText(form, 'durationMinutes', 4) || null,
    location: formText(form, 'location', 300) || null,
    instructions: formText(form, 'instructions', 600) || null,
    notes: formText(form, 'notes', 1100) || null,
  };
}

/** i18n key for an applicant-tracking RPC error code. */
const ATS_ERRORS: Record<string, string> = {
  not_found: 'employer.applicants.errors.notFound',
  forbidden: 'employer.errors.forbidden',
  invalid_status: 'employer.applicants.errors.invalidStatus',
  unchanged: 'employer.applicants.errors.unchanged',
  use_schedule_interview: 'employer.applicants.errors.useSchedule',
  correction_forbidden: 'employer.applicants.errors.correctionForbidden',
  note_required: 'employer.applicants.errors.noteRequired',
  note_too_long: 'validation.tooLong',
  correction_window: 'employer.applicants.errors.correctionWindow',
  application_closed: 'employer.applicants.errors.applicationClosed',
  interview_exists: 'employer.applicants.errors.interviewExists',
  not_active: 'employer.applicants.errors.interviewNotActive',
  rate_limited: 'errors.rate_limited',
  no_cv: 'employer.applicants.errors.noCv',
  cv_unavailable: 'employer.applicants.errors.cvUnavailable',
};
export const atsErrorKey = (code: string | undefined): string => (code && ATS_ERRORS[code]) || 'errors.unknown';

/** CV download outcomes the detail page explains (?cv=…); anything else is ignored. */
export const CV_NOTICES = ['no_cv', 'cv_unavailable', 'rate_limited', 'not_found', 'error'] as const;
export type CvNotice = (typeof CV_NOTICES)[number];
export const cvNotice = (v: string | undefined): CvNotice | null =>
  (CV_NOTICES as readonly string[]).includes(v ?? '') ? (v as CvNotice) : null;
