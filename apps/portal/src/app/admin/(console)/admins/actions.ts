'use server';

import { revalidatePath } from 'next/cache';
import { email as emailSchema } from '@samarth/shared';
import { readPublicEnv } from '@/lib/env';
import { dbFieldErrors, echoValues, formText, type FormState } from '@/lib/forms';
import { adminRpcErrorCode, adminUserErrorKey, banDurationFor, isAssignableAdminRole } from '@/lib/admin-users';
import { getAdminContext } from '@/server/admin';
import { logger } from '@/server/logger';
import { serviceClient, userClient } from '@/server/supabase';

// Admin user management (brief §13, D-90). The signed-in admin's own aal2 session calls the RPCs,
// which check admins.manage and write the audit log; the service role is used only afterwards, for
// the Auth operations SQL cannot do (create the login, end a deactivated admin's sessions).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Rpc = { ok: boolean; error?: string; fields?: Record<string, string>; email?: string };

export async function inviteAdmin(_prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getAdminContext();
  const supabase = await userClient();
  if (!supabase) return { status: 'error', error: 'shell.configRequired' };
  const values = echoValues(form);
  const parsedEmail = emailSchema.safeParse(formText(form, 'email', 300));
  const role = formText(form, 'role', 40);
  const fullName = formText(form, 'fullName', 80);
  const fields: Record<string, string> = {};
  if (!parsedEmail.success) fields.email = 'validation.invalidEmail';
  if (!isAssignableAdminRole(role)) fields.role = 'validation.required';
  if (!fullName) fields.fullName = 'validation.required';
  if (Object.keys(fields).length) return { status: 'error', fields, values };

  const { data, error } = await supabase.rpc('admin_authorize_invite', {
    p_email: parsedEmail.data!,
    p_role: role,
    p_full_name: fullName,
  });
  if (error) return { status: 'error', error: adminUserErrorKey(adminRpcErrorCode(error)), values };
  const r = data as Rpc;
  if (!r.ok) {
    if (r.error === 'validation') return { status: 'error', fields: dbFieldErrors(r.fields), values };
    return { status: 'error', error: adminUserErrorKey(r.error), values };
  }

  // Role comes from app_metadata, which only the service role can set and the role trigger reads once.
  const admin = serviceClient();
  const created = await admin.auth.admin.createUser({
    email: r.email!,
    email_confirm: true,
    app_metadata: { role: 'admin', admin_role: role, invited_by: ctx.userId },
    user_metadata: { full_name: fullName },
  });
  if (created.error) {
    logger.error('admin.invite_create_failed', { code: created.error.code });
    return { status: 'error', error: 'errors.unknown', values };
  }
  // Supabase Auth emails a password-set link that returns to the admin host.
  const sent = await admin.auth.resetPasswordForEmail(r.email!, {
    redirectTo: `${readPublicEnv().NEXT_PUBLIC_ADMIN_ORIGIN}/auth/confirm?next=/reset-password`,
  });
  revalidatePath('/admins');
  if (sent.error) {
    logger.warn('admin.invite_email_failed', { code: sent.error.code });
    return { status: 'success', message: 'admin.admins.createdNoEmail' };
  }
  return { status: 'success', message: 'admin.admins.invited' };
}

export async function changeAdminRole(_prev: FormState, form: FormData): Promise<FormState> {
  await getAdminContext();
  const supabase = await userClient();
  if (!supabase) return { status: 'error', error: 'shell.configRequired' };
  const user = formText(form, 'user', 64);
  const role = formText(form, 'role', 40);
  const reason = formText(form, 'reason', 500);
  if (!UUID.test(user)) return { status: 'error', error: 'admin.admins.errors.notFound' };
  const fields: Record<string, string> = {};
  if (!isAssignableAdminRole(role)) fields.role = 'validation.required';
  if (reason.length < 3) fields.reason = 'admin.reasonRequired';
  if (Object.keys(fields).length) return { status: 'error', fields };
  const { data, error } = await supabase.rpc('admin_set_admin_role', { p_user: user, p_role: role, p_reason: reason });
  if (error) return { status: 'error', error: adminUserErrorKey(adminRpcErrorCode(error)) };
  const r = data as Rpc;
  if (!r.ok) {
    if (r.error === 'validation') return { status: 'error', fields: { reason: 'admin.reasonRequired' } };
    return { status: 'error', error: adminUserErrorKey(r.error) };
  }
  revalidatePath('/admins');
  return { status: 'success', message: 'admin.admins.roleChanged' };
}

export async function setAdminActive(_prev: FormState, form: FormData): Promise<FormState> {
  await getAdminContext();
  const supabase = await userClient();
  if (!supabase) return { status: 'error', error: 'shell.configRequired' };
  const user = formText(form, 'user', 64);
  const active = formText(form, 'active') === 'true';
  const reason = formText(form, 'reason', 500);
  if (!UUID.test(user)) return { status: 'error', error: 'admin.admins.errors.notFound' };
  if (reason.length < 3) return { status: 'error', fields: { reason: 'admin.reasonRequired' } };
  const { data, error } = await supabase.rpc('admin_set_admin_active', {
    p_user: user,
    p_active: active,
    p_reason: reason,
  });
  if (error) return { status: 'error', error: adminUserErrorKey(adminRpcErrorCode(error)) };
  const r = data as Rpc;
  if (!r.ok) {
    if (r.error === 'validation') return { status: 'error', fields: { reason: 'admin.reasonRequired' } };
    return { status: 'error', error: adminUserErrorKey(r.error) };
  }
  // The database already denies a deactivated admin everything; also end their Auth sessions.
  const ban = await serviceClient().auth.admin.updateUserById(user, { ban_duration: banDurationFor(active) });
  if (ban.error) logger.warn('admin.ban_update_failed', { code: ban.error.code });
  revalidatePath('/admins');
  return { status: 'success', message: active ? 'admin.admins.reactivated' : 'admin.admins.deactivated' };
}
