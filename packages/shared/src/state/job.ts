import type { JobStatus } from '../enums';

/**
 * Job lifecycle state machine (ARCHITECTURE §5.3, D-18). Mirrors the SQL trigger
 * `app.enforce_job_transition`; both are tested against JOB_TRANSITIONS.
 *
 * Who may trigger each transition is part of the rule: a client can never move a
 * job to `active` — only the payment fulfilment / credit redemption paths (system).
 */
export type JobActor = 'employer' | 'admin' | 'system';

export interface JobTransition {
  from: JobStatus;
  to: JobStatus;
  actors: readonly JobActor[];
  reason: string;
}

export const JOB_TRANSITIONS: readonly JobTransition[] = [
  { from: 'draft', to: 'payment_pending', actors: ['system'], reason: 'checkout started' },
  {
    from: 'payment_pending',
    to: 'draft',
    actors: ['system'],
    reason: 'payment failed, cancelled or order expired',
  },
  {
    from: 'payment_pending',
    to: 'active',
    actors: ['system'],
    reason: 'verified payment fulfilled',
  },
  { from: 'draft', to: 'active', actors: ['system'], reason: 'prepaid credit redeemed' },
  { from: 'active', to: 'paused', actors: ['employer'], reason: 'employer pauses' },
  {
    from: 'paused',
    to: 'active',
    actors: ['employer'],
    reason: 'employer resumes (if not expired)',
  },
  { from: 'active', to: 'closed', actors: ['employer'], reason: 'employer closes' },
  { from: 'paused', to: 'closed', actors: ['employer'], reason: 'employer closes' },
  { from: 'active', to: 'expired', actors: ['system'], reason: 'validity or deadline reached' },
  { from: 'paused', to: 'expired', actors: ['system'], reason: 'validity or deadline reached' },
  { from: 'suspended', to: 'expired', actors: ['system'], reason: 'validity reached while hidden' },
  {
    from: 'active',
    to: 'suspended',
    actors: ['admin'],
    reason: 'admin hides during investigation',
  },
  {
    from: 'paused',
    to: 'suspended',
    actors: ['admin'],
    reason: 'admin hides during investigation',
  },
  { from: 'suspended', to: 'active', actors: ['admin'], reason: 'admin restores (if not expired)' },
  { from: 'closed', to: 'payment_pending', actors: ['system'], reason: 'renewal checkout started' },
  {
    from: 'expired',
    to: 'payment_pending',
    actors: ['system'],
    reason: 'renewal checkout started',
  },
  { from: 'closed', to: 'active', actors: ['system'], reason: 'renewal via prepaid credit' },
  { from: 'expired', to: 'active', actors: ['system'], reason: 'renewal via prepaid credit' },
  // Admin removal from any non-removed state.
  ...(
    ['draft', 'payment_pending', 'active', 'paused', 'closed', 'expired', 'suspended'] as const
  ).map((from): JobTransition => ({
    from,
    to: 'removed',
    actors: ['admin'],
    reason: 'admin removes',
  })),
];

export function canTransitionJob(from: JobStatus, to: JobStatus, actor: JobActor): boolean {
  return JOB_TRANSITIONS.some((t) => t.from === from && t.to === to && t.actors.includes(actor));
}

/** Statuses in which candidates can discover the job (still subject to expires_at). */
export const JOB_DISCOVERABLE: readonly JobStatus[] = ['active'];

/** Whether a job accepts new applications at `now`. */
export function jobAcceptsApplications(
  job: { status: JobStatus; expiresAt: Date | null },
  now: Date = new Date(),
): boolean {
  return (
    job.status === 'active' && job.expiresAt !== null && now.getTime() < job.expiresAt.getTime()
  );
}

/** Employer-facing actions available for a status (UI convenience only; server enforces). */
export function employerJobActions(
  status: JobStatus,
): Array<'edit' | 'pause' | 'resume' | 'close' | 'renew' | 'checkout'> {
  switch (status) {
    case 'draft':
      return ['edit', 'checkout'];
    case 'active':
      return ['edit', 'pause', 'close'];
    case 'paused':
      return ['edit', 'resume', 'close'];
    case 'closed':
    case 'expired':
      return ['renew'];
    default:
      return [];
  }
}

/**
 * Listing expiry = min(publishedAt + validityDays, end of deadline day in IST).
 * Deadline is a calendar date (YYYY-MM-DD) interpreted in Asia/Kolkata (UTC+05:30, no DST).
 */
export function computeJobExpiry(
  publishedAt: Date,
  validityDays: number,
  deadline: string | null,
): Date {
  const byValidity = new Date(publishedAt.getTime() + validityDays * 24 * 60 * 60 * 1000);
  if (!deadline) return byValidity;
  const endOfDeadlineIst = new Date(`${deadline}T23:59:59.999+05:30`);
  if (Number.isNaN(endOfDeadlineIst.getTime())) throw new Error(`Invalid deadline: ${deadline}`);
  return endOfDeadlineIst < byValidity ? endOfDeadlineIst : byValidity;
}

/** Fields that become read-only once a published job has received an application (D-16). */
export const JOB_LOCKED_AFTER_APPLICATIONS = [
  'title',
  'sectorId',
  'categoryId',
  'salaryMin',
  'salaryMax',
  'salaryPeriod',
  'salaryDisclosed',
  'localityId',
  'employmentTypeCode',
  'shiftCodes',
] as const;
