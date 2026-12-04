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
  'rewards.manage',
  'packages.manage',
  'taxonomy.manage',
  'content.manage',
  'exports.aggregate',
  'exports.personal_data',
  'admins.manage',
  'audit.read',
  'data_requests.manage',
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
  ],
  finance: [
    'dashboard.view',
    'analytics.view',
    'employers.read',
    'jobs.read',
    'payments.read',
    'payments.refund',
    'rewards.manage',
    'packages.manage',
    'exports.aggregate',
    'audit.read',
  ],
  analyst: ['dashboard.view', 'analytics.view', 'exports.aggregate'],
  support: [],
};

export function roleHasPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
