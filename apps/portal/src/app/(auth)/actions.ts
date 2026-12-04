'use server';

import { redirect } from 'next/navigation';
import { email as emailSchema, employerRegistrationSchema, password } from '@samarth/shared';
import { readPublicEnv } from '@/lib/env';
import { echoValues, formBool, formText, safeNext, zodFieldErrors, type FormState } from '@/lib/forms';
import { sessionUserFromClaims } from '@/lib/session';
import { EMPLOYER_TERMS_VERSION, authErrorKey } from '@/lib/auth-errors';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

const unavailable: FormState = { status: 'error', error: 'shell.configRequired' };

/** Employer sign-in (EMPLOYER-003). Messages never reveal whether an email is registered. */
export async function signInEmployer(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const email = formText(form, 'email', 254).toLowerCase();
  const pass = typeof form.get('password') === 'string' ? (form.get('password') as string) : '';
  if (!email || !pass) {
    return { status: 'error', error: 'auth.errors.invalidCredentials', values: { email } };
  }
  const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
  if (error) {
    return { status: 'error', error: authErrorKey(error), values: { email } };
  }
  const { data } = await supabase.auth.getClaims();
  const user = sessionUserFromClaims(data?.claims as Record<string, unknown> | undefined);
  if (!user || user.kind !== 'employer') {
    // Candidate, admin or suspended accounts cannot use the employer portal.
    await supabase.auth.signOut({ scope: 'local' });
    return { status: 'error', error: 'auth.errors.notEmployerAccount', values: { email } };
  }
  redirect(safeNext(formText(form, 'next', 200), '/dashboard'));
}

/** Employer registration (Enterprise brief §4, D-77). Email confirmation is required before sign-in. */
export async function registerEmployer(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const values = echoValues(form, ['password']);
  const parsed = employerRegistrationSchema.safeParse({
    fullName: formText(form, 'fullName', 200),
    email: formText(form, 'email', 300),
    password: typeof form.get('password') === 'string' ? form.get('password') : '',
    mobile: formText(form, 'mobile', 20),
    acceptTerms: formBool(form, 'acceptTerms'),
  });
  if (!parsed.success) {
    return { status: 'error', fields: zodFieldErrors(parsed.error), values };
  }
  const { fullName, email, mobile } = parsed.data;
  const { error } = await supabase.auth.signUp({
    email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${readPublicEnv().NEXT_PUBLIC_APP_ORIGIN}/auth/confirm?next=/onboarding`,
      // Labels only: the database derives the role and never trusts metadata for access.
      data: { full_name: fullName, mobile, terms_version: EMPLOYER_TERMS_VERSION },
    },
  });
  if (error) {
    const key = authErrorKey(error);
    if (key === 'auth.errors.weakPassword') {
      return { status: 'error', fields: { password: 'validation.weakPassword' }, values };
    }
    if (key === 'validation.invalidEmail') {
      return { status: 'error', fields: { email: key }, values };
    }
    // An existing address gets the same answer as a new one (no account enumeration).
    if (key !== 'auth.errors.accountExists') {
      logger.warn('auth.sign_up_failed', { code: error.code, status: error.status });
      return { status: 'error', error: key, values };
    }
  }
  redirect('/check-email');
}

/** Sends the confirmation email again. Always answers the same way. */
export async function resendConfirmation(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const parsed = emailSchema.safeParse(formText(form, 'email', 300));
  if (!parsed.success) return { status: 'error', fields: { email: 'validation.invalidEmail' } };
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: parsed.data,
    options: { emailRedirectTo: `${readPublicEnv().NEXT_PUBLIC_APP_ORIGIN}/auth/confirm?next=/onboarding` },
  });
  if (error && authErrorKey(error) === 'errors.rate_limited') {
    return { status: 'error', error: 'errors.rate_limited' };
  }
  return { status: 'success', message: 'auth.checkEmail.resent' };
}

/** Password reset request (EMPLOYER-003). Same answer whether or not the account exists. */
export async function requestPasswordReset(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const parsed = emailSchema.safeParse(formText(form, 'email', 300));
  if (!parsed.success) return { status: 'error', fields: { email: 'validation.invalidEmail' } };
  const origin = formText(form, 'surface') === 'admin'
    ? readPublicEnv().NEXT_PUBLIC_ADMIN_ORIGIN
    : readPublicEnv().NEXT_PUBLIC_APP_ORIGIN;
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${origin}/auth/confirm?next=/reset-password`,
  });
  if (error && authErrorKey(error) === 'errors.rate_limited') {
    return { status: 'error', error: 'errors.rate_limited' };
  }
  return { status: 'success', message: 'auth.forgot.sent' };
}

/** Sets a new password for the signed-in user (after a recovery link, or from account settings). */
export async function updatePassword(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const next = typeof form.get('password') === 'string' ? (form.get('password') as string) : '';
  const confirm = typeof form.get('confirm') === 'string' ? (form.get('confirm') as string) : '';
  const parsed = password.safeParse(next);
  if (!parsed.success) return { status: 'error', fields: { password: 'validation.weakPassword' } };
  if (next !== confirm) return { status: 'error', fields: { confirm: 'auth.errors.passwordMismatch' } };
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims) return { status: 'error', error: 'auth.errors.linkExpired' };
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) return { status: 'error', error: authErrorKey(error) };
  return { status: 'success', message: 'auth.reset.done' };
}
