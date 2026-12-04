// Team management helpers (pure, unit-tested): RPC error codes → i18n keys, invitation links and
// activity labels. Authority lives in the database RPCs (D-76); these only shape the UI.
import { ASSIGNABLE_COMPANY_ROLES, type CompanyRole } from '@samarth/shared';

const TEAM_ERRORS: Record<string, string> = {
  already_member: 'employer.team.errors.alreadyMember',
  already_invited: 'employer.team.errors.alreadyInvited',
  rate_limited: 'errors.rate_limited',
  not_found: 'employer.team.errors.notFound',
  invalid_state: 'employer.team.errors.invalidState',
  owner_protected: 'employer.team.errors.ownerProtected',
  member_inactive: 'employer.team.errors.memberInactive',
  not_hr_admin: 'employer.team.errors.notHrAdmin',
  forbidden: 'employer.errors.forbidden',
  invalid: 'employer.invite.errors.invalid',
  used: 'employer.invite.errors.used',
  expired: 'employer.invite.errors.expired',
  email_mismatch: 'employer.invite.errors.emailMismatch',
  company_unavailable: 'employer.invite.errors.companyUnavailable',
};

export function teamErrorKey(code: string | undefined | null): string {
  return (code && TEAM_ERRORS[code]) || 'errors.unknown';
}

/** Postgres "insufficient_privilege" raised by an RPC guard. */
export function isForbidden(error: { code?: string } | null | undefined): boolean {
  return error?.code === '42501';
}

/** Invitation tokens are 64 lower-case hex characters; anything else is rejected before any RPC. */
export function isInvitationToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && /^[0-9a-f]{64}$/.test(token);
}

export function invitationLink(appOrigin: string, token: string): string {
  return `${appOrigin.replace(/\/+$/, '')}/invite/${token}`;
}

export function isAssignableRole(role: string): role is Exclude<CompanyRole, 'owner'> {
  return (ASSIGNABLE_COMPANY_ROLES as readonly string[]).includes(role);
}

export interface ActivityItem {
  kind: 'team' | 'verification';
  event: string;
  from: string | null;
  to: string | null;
  subject: string | null;
  actor: string | null;
  actor_kind?: string;
  at: string;
}

/** i18n key for one activity line (params: actor, subject, from, to). */
export function activityKey(item: ActivityItem): string {
  if (item.kind === 'verification') return `employer.activity.verification.${item.event}`;
  return `employer.activity.team.${item.event}`;
}
