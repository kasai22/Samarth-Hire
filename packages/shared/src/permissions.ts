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
  'audit.read',
  'data_requests.manage',
  'support.read',
  'support.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/**
 * D-109: one Admin role holds every permission. Permissions stay fine-grained so every RPC and RLS
 * policy keeps checking a named capability (and a later multi-admin version can split them again).
 */
export const ROLE_PERMISSIONS: Readonly<Record<AdminRole, readonly Permission[]>> = {
  admin: PERMISSIONS,
};

export function roleHasPermission(role: AdminRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}
