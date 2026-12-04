// Admin user management helpers (pure, unit-tested). Authority is in the SQL RPCs (admins.manage).
import { ASSIGNABLE_ADMIN_ROLES, type AdminRole } from '@samarth/shared';

const ADMIN_USER_ERRORS: Record<string, string> = {
  exists: 'admin.admins.errors.exists',
  self: 'admin.admins.errors.self',
  not_found: 'admin.admins.errors.notFound',
  rate_limited: 'errors.rate_limited',
  forbidden: 'admin.errors.forbidden',
  last_super_admin: 'admin.admins.errors.lastSuperAdmin',
};

export function adminUserErrorKey(code: string | null | undefined): string {
  return (code && ADMIN_USER_ERRORS[code]) || 'errors.unknown';
}

export function isAssignableAdminRole(role: string): role is AdminRole {
  return (ASSIGNABLE_ADMIN_ROLES as readonly string[]).includes(role);
}

/** Supabase ban duration used to end a deactivated admin's sessions (D-90); 'none' lifts it. */
export function banDurationFor(active: boolean): string {
  return active ? 'none' : '876000h';
}

/** Maps the database's last-super-admin check violation to an error code. */
export function adminRpcErrorCode(error: { code?: string; message?: string }): string {
  if (error.code === '42501') return 'forbidden';
  if (error.code === '23514' && /super admin/i.test(error.message ?? '')) return 'last_super_admin';
  return 'unknown';
}
