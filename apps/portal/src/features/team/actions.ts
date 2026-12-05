'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { email as emailSchema, isBillingAccess } from '@samarth/shared';
import { readPublicEnv } from '@/lib/env';
import { echoValues, formText, type FormState } from '@/lib/forms';
import { invitationLink, isAssignableRole, isForbidden, isInvitationToken, teamErrorKey } from '@/lib/team';
import { adapters } from '@/server/adapters';
import { getEmployerContext } from '@/server/employer';
import { recordDelivery } from '@/server/deliveries';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

// Team management (brief §5). Every action is re-checked by the database RPC (team.manage etc.);
// the page only hides controls a role cannot use.

const unavailable: FormState = { status: 'error', error: 'shell.configRequired' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RpcResult {
  ok: boolean;
  error?: string;
  fields?: Record<string, string>;
  token?: string;
  email?: string;
  invitation_id?: string;
}

/** Emails the invitation link. The console provider delivers nothing, so the link is handed back. */
async function deliverInvitation(r: RpcResult, companyName: string, role: string): Promise<FormState> {
  const link = invitationLink(readPublicEnv().NEXT_PUBLIC_APP_ORIGIN, r.token!);
  const sender = adapters().email;
  try {
    const sent = await sender.send({
      to: r.email!,
      template: 'team_invitation',
      params: { company: companyName, role, link },
      dedupeKey: `team_invitation:${r.invitation_id}:${Date.now()}`,
    });
    if (sender.name !== 'console') {
      await recordDelivery({ channel: 'email', template: 'team_invitation', provider: sender.name, to: r.email!, status: 'sent', providerMessageId: sent.id });
    }
  } catch (err) {
    logger.warn('team.invitation_email_failed', { message: (err as Error).message });
    await recordDelivery({ channel: 'email', template: 'team_invitation', provider: sender.name, to: r.email!, status: 'failed', error: (err as Error).message.slice(0, 100) });
    return { status: 'success', message: 'employer.team.inviteNotSent', data: { link } };
  }
  // D-85: a console "send" is not a delivery; never claim the email went out.
  if (sender.name === 'console') {
    return { status: 'success', message: 'employer.team.inviteNotSent', data: { link } };
  }
  return { status: 'success', message: 'employer.team.inviteSent' };
}

async function companyContext() {
  const ctx = await getEmployerContext();
  return ctx.company ? ctx : null;
}

export async function inviteMember(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const ctx = await companyContext();
  if (!ctx) return { status: 'error', error: 'employer.errors.forbidden' };
  const values = echoValues(form);
  const address = emailSchema.safeParse(formText(form, 'email', 300));
  const role = formText(form, 'role', 40);
  const fields: Record<string, string> = {};
  if (!address.success) fields.email = 'validation.invalidEmail';
  if (!isAssignableRole(role)) fields.role = 'validation.required';
  if (Object.keys(fields).length) return { status: 'error', fields, values };

  const { data, error } = await supabase.rpc('invite_company_member', { p_email: address.data!, p_role: role });
  if (error) {
    if (isForbidden(error)) return { status: 'error', error: 'employer.errors.forbidden', values };
    logger.error('team.invite_failed', { code: error.code });
    return { status: 'error', error: 'errors.unknown', values };
  }
  const r = data as RpcResult;
  if (!r.ok) {
    if (r.error === 'validation') {
      return {
        status: 'error',
        fields: {
          ...(r.fields?.email ? { email: 'validation.invalidEmail' } : {}),
          ...(r.fields?.role ? { role: 'validation.required' } : {}),
        },
        values,
      };
    }
    return { status: 'error', error: teamErrorKey(r.error), values };
  }
  revalidatePath('/team');
  return deliverInvitation(r, ctx.company!.name, role);
}

/** Runs a single-id team RPC and maps its result. */
async function teamRpc(
  fn: string,
  args: Record<string, unknown>,
  success: string,
): Promise<FormState & { result?: RpcResult }> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (isForbidden(error)) return { status: 'error', error: 'employer.errors.forbidden' };
    logger.error('team.rpc_failed', { fn, code: error.code });
    return { status: 'error', error: 'errors.unknown' };
  }
  const r = data as RpcResult;
  if (!r.ok) return { status: 'error', error: teamErrorKey(r.error === 'validation' ? 'invalid_state' : r.error) };
  revalidatePath('/team');
  revalidatePath('/activity');
  return { status: 'success', message: success, result: r };
}

function idFrom(form: FormData, key: string): string | null {
  const v = formText(form, key, 64);
  return UUID.test(v) ? v : null;
}

export async function resendInvitation(_prev: FormState, form: FormData): Promise<FormState> {
  const id = idFrom(form, 'invitation');
  const ctx = await companyContext();
  if (!id || !ctx) return { status: 'error', error: 'employer.team.errors.notFound' };
  const res = await teamRpc('resend_company_invitation', { p_invitation: id }, 'employer.team.inviteSent');
  if (res.status !== 'success' || !res.result) return res;
  return deliverInvitation(res.result, ctx.company!.name, formText(form, 'role', 40));
}

export async function revokeInvitation(_prev: FormState, form: FormData): Promise<FormState> {
  const id = idFrom(form, 'invitation');
  if (!id) return { status: 'error', error: 'employer.team.errors.notFound' };
  return strip(await teamRpc('revoke_company_invitation', { p_invitation: id }, 'employer.team.revoked'));
}

export async function changeMemberRole(_prev: FormState, form: FormData): Promise<FormState> {
  const user = idFrom(form, 'user');
  const role = formText(form, 'role', 40);
  if (!user) return { status: 'error', error: 'employer.team.errors.notFound' };
  if (!isAssignableRole(role)) return { status: 'error', fields: { role: 'validation.required' } };
  return strip(await teamRpc('set_company_member_role', { p_user: user, p_role: role }, 'employer.team.roleChanged'));
}

/** Owner only (re-checked by the RPC): an HR Admin's billing access, full / view / none (D-104). */
export async function setMemberBillingAccess(_prev: FormState, form: FormData): Promise<FormState> {
  const user = idFrom(form, 'user');
  const access = formText(form, 'access', 10);
  if (!user) return { status: 'error', error: 'employer.team.errors.notFound' };
  if (!isBillingAccess(access)) return { status: 'error', fields: { access: 'validation.required' } };
  const res = await teamRpc(
    'set_company_member_billing_access',
    { p_user: user, p_access: access },
    'employer.team.billingAccessChanged',
  );
  return strip(res);
}

export async function setMemberActive(_prev: FormState, form: FormData): Promise<FormState> {
  const user = idFrom(form, 'user');
  if (!user) return { status: 'error', error: 'employer.team.errors.notFound' };
  const active = formText(form, 'active') === 'true';
  return strip(
    await teamRpc(
      'set_company_member_active',
      { p_user: user, p_active: active },
      active ? 'employer.team.reactivated' : 'employer.team.deactivated',
    ),
  );
}

export async function removeMember(_prev: FormState, form: FormData): Promise<FormState> {
  const user = idFrom(form, 'user');
  if (!user) return { status: 'error', error: 'employer.team.errors.notFound' };
  return strip(await teamRpc('remove_company_member', { p_user: user }, 'employer.team.removed'));
}

export async function transferOwnership(_prev: FormState, form: FormData): Promise<FormState> {
  const user = idFrom(form, 'user');
  if (!user) return { status: 'error', error: 'employer.team.errors.notFound' };
  const res = await teamRpc('transfer_company_ownership', { p_user: user }, 'employer.team.transferred');
  if (res.status === 'success') revalidatePath('/', 'layout');
  return strip(res);
}

/** Drops the raw RPC result (it can hold an invitation token) before the state reaches the browser. */
function strip(s: FormState & { result?: RpcResult }): FormState {
  const out = { ...s };
  delete out.result;
  return out;
}

/** Accepts an invitation link (the signed-in account's confirmed email must match). */
export async function acceptInvitation(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const token = formText(form, 'token', 80);
  if (!isInvitationToken(token)) return { status: 'error', error: 'employer.invite.errors.invalid' };
  await getEmployerContext();
  const { data, error } = await supabase.rpc('accept_company_invitation', { p_token: token });
  if (error) {
    logger.error('team.accept_failed', { code: error.code });
    return { status: 'error', error: isForbidden(error) ? 'employer.invite.errors.notEmployer' : 'errors.unknown' };
  }
  const r = data as RpcResult;
  if (!r.ok) return { status: 'error', error: teamErrorKey(r.error) };
  revalidatePath('/', 'layout');
  redirect('/dashboard');
}

/** Accepts a pending invitation listed on onboarding (matched by the user's own email). */
export async function acceptMyInvitation(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const id = idFrom(form, 'invitation');
  if (!id) return { status: 'error', error: 'employer.invite.errors.invalid' };
  await getEmployerContext();
  const { data, error } = await supabase.rpc('accept_my_invitation', { p_invitation: id });
  if (error) {
    logger.error('team.accept_failed', { code: error.code });
    return { status: 'error', error: 'errors.unknown' };
  }
  const r = data as RpcResult;
  if (!r.ok) return { status: 'error', error: teamErrorKey(r.error) };
  revalidatePath('/', 'layout');
  redirect('/dashboard');
}
