import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { ADMIN_ROLES, type AdminRole, type Permission } from '@samarth/shared';
import { adminGatePath, navigateTo } from '@/lib/action-navigation';
import type { FormState } from '@/lib/forms';
import { gateFor } from '@/lib/session';
import { getSessionUser } from './auth';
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

type AdminContextResult = { ctx: AdminContext } | { to: string };

/**
 * The signed-in admin from the database (admin_me), not only from token claims: a role change or
 * deactivation applies on the next page load even before the access token refreshes. Requires MFA.
 * Returns where to send the visitor instead of redirecting, so pages and actions can each navigate
 * in the way that works for them (lib/action-navigation.ts).
 */
const loadAdminContext = cache(async (): Promise<AdminContextResult> => {
  const gate = adminGatePath(gateFor('admin', await getSessionUser()));
  if (gate) return { to: gate };
  const supabase = await userClient();
  if (!supabase) return { to: '/login' };
  const { data, error } = await supabase.rpc('admin_me');
  if (error || !data) {
    logger.error('admin.me_failed', { code: error?.code });
    throw new Error('admin_context_unavailable');
  }
  const me = data as AdminMeRow;
  if (!me.is_admin || !me.is_active || !ADMIN_ROLES.includes(me.role as AdminRole)) {
    await supabase.auth.signOut({ scope: 'local' });
    return { to: '/login?error=deactivated' };
  }
  return {
    ctx: {
      userId: me.user_id!,
      email: me.email ?? '',
      fullName: me.full_name ?? null,
      role: me.role as AdminRole,
      permissions: me.permissions ?? [],
    },
  };
});

/** Admin pages and layouts: the admin context, or a redirect to /login or /mfa. */
export const getAdminContext = cache(async (): Promise<AdminContext> => {
  const r = await loadAdminContext();
  if ('to' in r) redirect(r.to);
  return r.ctx;
});

/**
 * Admin server actions: the same checks as getAdminContext, but a refused visitor gets a
 * { status: 'redirect' } form state for the browser to follow. Actions on the admin host must not
 * call redirect() (see lib/action-navigation.ts).
 */
export async function adminActionContext(): Promise<AdminContext | Extract<FormState, { status: 'redirect' }>> {
  const r = await loadAdminContext();
  return 'to' in r ? navigateTo(r.to) : r.ctx;
}

/** True when adminActionContext refused the visitor. */
export function isRefused(
  r: AdminContext | Extract<FormState, { status: 'redirect' }>,
): r is Extract<FormState, { status: 'redirect' }> {
  return 'status' in r;
}

export function adminCan(ctx: AdminContext, permission: Permission): boolean {
  return ctx.permissions.includes(permission);
}
