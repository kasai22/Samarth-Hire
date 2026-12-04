import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { ADMIN_ROLES, type AdminRole, type Permission } from '@samarth/shared';
import { requireAdmin } from './auth';
import { logger } from './logger';
import { userClient } from './supabase';

export interface AdminContext {
  userId: string;
  email: string;
  fullName: string | null;
  role: AdminRole;
  permissions: Permission[];
}

interface AdminMeRow {
  is_admin: boolean;
  user_id?: string;
  email?: string;
  full_name?: string | null;
  role?: string;
  is_active?: boolean;
  aal?: string;
  permissions?: Permission[];
}

/**
 * The signed-in admin from the database (admin_me), not only from token claims: a role change or
 * deactivation applies on the next page load even before the access token refreshes. Requires MFA.
 */
export const getAdminContext = cache(async (): Promise<AdminContext> => {
  await requireAdmin();
  const supabase = await userClient();
  if (!supabase) redirect('/login');
  const { data, error } = await supabase.rpc('admin_me');
  if (error || !data) {
    logger.error('admin.me_failed', { code: error?.code });
    throw new Error('admin_context_unavailable');
  }
  const me = data as AdminMeRow;
  if (!me.is_admin || !me.is_active || !ADMIN_ROLES.includes(me.role as AdminRole)) {
    await supabase.auth.signOut({ scope: 'local' });
    redirect('/login?error=deactivated');
  }
  return {
    userId: me.user_id!,
    email: me.email ?? '',
    fullName: me.full_name ?? null,
    role: me.role as AdminRole,
    permissions: me.permissions ?? [],
  };
});

export function adminCan(ctx: AdminContext, permission: Permission): boolean {
  return ctx.permissions.includes(permission);
}
