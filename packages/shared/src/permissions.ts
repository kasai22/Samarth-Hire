import type { AdminRole } from './enums';

/** Admin permission keys (ARCHITECTURE §6). Seeded into `admin_role_permissions` by migration. */
export const PERMISSIONS = [
  'dashboard.view',
  'analytics.view',
  'candidates.read',
  'candidates.manage',
  'employers.read',
  'employers.manage',
  'jobs.read',
  'jobs.moderate',
  'applications.read',
  'applications.intervene',
  'reports.manage',
  'payments.read',
  'payments.refund',
  'refunds.request',
  'rewards.manage',
  'packages.manage',
  'taxonomy.manage',
  'content.manage',
  'exports.aggregate',
  'exports.personal_data',
  'admins.manage',
  'audit.read',
  'data_requests.manage',
  'support.read',
  'support.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = PERMISSIONS;

export const ROLE_PERMISSIONS: Readonly<Record<AdminRole, readonly Permission[]>> = {
  super_admin: ALL,
  operations: [
    'dashboard.view',
    'analytics.view',
    'candidates.read',
    'candidates.manage',
    'employers.read',
    'employers.manage',
    'jobs.read',
    'jobs.moderate',
    'applications.read',
    'applications.intervene',
    'reports.manage',
    'payments.read',
    'taxonomy.manage',
    'content.manage',
    'exports.aggregate',
    'exports.personal_data',
    'audit.read',
    'data_requests.manage',
    'support.read',
  ],
  finance: [
    'dashboard.view',
    'analytics.view',
    'employers.read',
    'jobs.read',
    'payments.read',
    'payments.refund',
    'refunds.request',
    'rewards.manage',
    'packages.manage',
    'exports.aggregate',
    'audit.read',
    'support.read',
  ],
  analyst: ['dashboard.view', 'analytics.view', 'exports.aggregate'],
  // D-80: lookup and support cases; refund requests only (never approval), no payments data or exports.
  support: [
    'dashboard.view',
    'analytics.view',
    'candidates.read',
    'employers.read',
    'jobs.read',
    'refunds.request',
    'support.read',
    'support.manage',
  ],
};

export function roleHasPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Roles offered when creating or changing an admin; `analyst` is legacy only (D-80). */
export const ASSIGNABLE_ADMIN_ROLES: readonly AdminRole[] = ['super_admin', 'operations', 'finance', 'support'];
