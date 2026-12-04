/**
 * Employer team roles and permissions (D-76). The database is the authority: these values mirror
 * `public.company_role_permissions` and are parity-tested against it. The portal uses them only to
 * decide what to show; every RPC and RLS policy re-checks `app.has_company_permission`.
 */
export const COMPANY_ROLES = ['owner', 'hr_admin', 'recruiter', 'hiring_manager'] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

/** Roles an owner can give through an invitation or role change (ownership moves only by transfer). */
export const ASSIGNABLE_COMPANY_ROLES: readonly CompanyRole[] = [
  'hr_admin',
  'recruiter',
  'hiring_manager',
];

export const COMPANY_PERMISSIONS = [
  'company.view',
  'company.manage',
  'team.view',
  'team.manage',
  'jobs.create',
  'jobs.view_all',
  'jobs.manage_all',
  'jobs.manage_assigned',
  'jobs.publish',
  'applications.view_all',
  'applications.view_assigned',
  'applications.manage',
  'applications.correct',
  'interviews.manage',
  'notes.write',
  'feedback.write',
  'billing.view',
  'billing.purchase',
  'analytics.view',
  'activity.view',
] as const;
export type CompanyPermission = (typeof COMPANY_PERMISSIONS)[number];

export const COMPANY_ROLE_PERMISSIONS: Readonly<Record<CompanyRole, readonly CompanyPermission[]>> =
  {
    owner: COMPANY_PERMISSIONS,
    hr_admin: [
      'company.view',
      'team.view',
      'jobs.create',
      'jobs.view_all',
      'jobs.manage_all',
      'jobs.manage_assigned',
      'jobs.publish',
      'applications.view_all',
      'applications.view_assigned',
      'applications.manage',
      'applications.correct',
      'interviews.manage',
      'notes.write',
      'feedback.write',
      'billing.view',
      // D-104: HR Admins buy packages unless the Owner limits their billing access.
      'billing.purchase',
      'analytics.view',
      'activity.view',
    ],
    recruiter: [
      'company.view',
      'team.view',
      'jobs.create',
      'jobs.manage_assigned',
      'jobs.publish',
      'applications.view_assigned',
      'applications.manage',
      'interviews.manage',
      'notes.write',
      'feedback.write',
    ],
    hiring_manager: [
      'company.view',
      'team.view',
      'applications.view_assigned',
      'notes.write',
      'feedback.write',
    ],
  };

export function isCompanyRole(v: unknown): v is CompanyRole {
  return typeof v === 'string' && (COMPANY_ROLES as readonly string[]).includes(v);
}

export function companyRoleHas(role: CompanyRole, permission: CompanyPermission): boolean {
  return COMPANY_ROLE_PERMISSIONS[role].includes(permission);
}

/**
 * Billing access an Owner can give an HR Administrator (D-104). Mirrors
 * `app.member_permission_allowed` (parity-tested): it only narrows billing permissions the role has.
 */
export const BILLING_ACCESS = ['full', 'view', 'none'] as const;
export type BillingAccess = (typeof BILLING_ACCESS)[number];

export function isBillingAccess(v: unknown): v is BillingAccess {
  return typeof v === 'string' && (BILLING_ACCESS as readonly string[]).includes(v);
}

export function memberPermissionAllowed(
  role: CompanyRole,
  access: BillingAccess,
  permission: CompanyPermission,
): boolean {
  if (!permission.startsWith('billing.') || role !== 'hr_admin') return true;
  return access === 'full' || (access === 'view' && permission === 'billing.view');
}
