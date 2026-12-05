/**
 * Canonical domain enumerations. These values MUST match the Postgres enums in
 * supabase/migrations (checked by packages/db-tests `enum-parity.test.ts`).
 */

export const USER_ROLES = ['candidate', 'employer', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ['active', 'suspended', 'deletion_requested', 'deleted'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const LANGUAGES = ['en', 'te'] as const;
export type Language = (typeof LANGUAGES)[number];

/** D-109: the MVP has one Admin role with full administrative permissions. */
export const ADMIN_ROLES = ['admin'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

/**
 * Every value of the Postgres `admin_role` enum. Only `admin` can be stored (check constraint); the
 * others are retired multi-role values that Postgres cannot drop safely (D-109).
 */
export const ADMIN_ROLE_DB_VALUES = [
  'super_admin',
  'operations',
  'finance',
  'analyst',
  'support',
  'admin',
] as const;

/** Job lifecycle (D-18). */
export const JOB_STATUSES = [
  'draft',
  'payment_pending',
  'active',
  'paused',
  'closed',
  'expired',
  'suspended',
  'removed',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

/** Six approved applicant statuses, in standard forward order (PRD §10.2). */
export const APPLICATION_STATUSES = [
  'applied',
  'shortlisted',
  'contacted',
  'interview_scheduled',
  'selected',
  'rejected',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** Interview types and statuses (D-85). Mirror the `interviews` check constraints (parity-tested). */
export const INTERVIEW_KINDS = ['in_person', 'phone', 'video'] as const;
export type InterviewKind = (typeof INTERVIEW_KINDS)[number];
export const INTERVIEW_STATUSES = ['scheduled', 'rescheduled', 'cancelled', 'completed'] as const;
export type InterviewStatus = (typeof INTERVIEW_STATUSES)[number];

export const ORDER_STATUSES = [
  'created',
  'pending',
  'paid',
  'failed',
  'cancelled',
  'expired',
  'refund_pending',
  'refunded',
  'partially_refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const FULFILMENT_STATUSES = ['not_required', 'pending', 'fulfilled', 'failed'] as const;
export type FulfilmentStatus = (typeof FULFILMENT_STATUSES)[number];

export const ORDER_EXCEPTIONS = [
  'none',
  'paid_unfulfilled',
  'amount_mismatch',
  'late_payment',
  'duplicate_payment',
  'webhook_delayed',
] as const;
export type OrderException = (typeof ORDER_EXCEPTIONS)[number];

export const PACKAGE_KINDS = [
  'single_post',
  'featured_addon',
  'bundle',
  'candidate_database',
] as const;
export type PackageKind = (typeof PACKAGE_KINDS)[number];

export const TAX_MODES = ['exclusive', 'inclusive'] as const;
export type TaxMode = (typeof TAX_MODES)[number];

export const SALARY_PERIODS = ['month', 'week', 'day'] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

/** Company verification (D-79): unverified = Not submitted, pending = Submitted. */
export const VERIFICATION_STATES = [
  'unverified',
  'pending',
  'under_review',
  'info_requested',
  'verified',
  'rejected',
] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

export const REPORT_TARGETS = ['job', 'company', 'candidate'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_STATUSES = [
  'open',
  'investigating',
  'resolved',
  'dismissed',
  'escalated',
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const ACTOR_KINDS = ['candidate', 'employer', 'admin', 'system'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

export const TAXONOMY_KINDS = [
  'education',
  'experience_band',
  'availability',
  'shift',
  'employment_type',
  'benefit',
  'skill',
  'report_reason',
  'job_close_reason',
  'moderation_reason',
  'education_stream',
] as const;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];

export const CONSENT_PURPOSES = [
  'privacy_notice',
  'terms',
  'application_sharing_notice',
  'employer_terms',
  'future_database_discovery',
  'age_18_plus',
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** Referral attribution lifecycle (D-67). */
export const REFERRAL_STATUSES = ['pending', 'eligible', 'held', 'rejected'] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];
