'use server';

import { navigateTo } from '@/lib/action-navigation';
import { authErrorKey } from '@/lib/auth-errors';
import { formText, type FormState } from '@/lib/forms';
import { sessionUserFromClaims } from '@/lib/session';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

// Admin sign-in and TOTP MFA (brief §13). Every admin login must pass a TOTP challenge: Supabase
// issues an aal1 session after the password, and admin pages and admin RLS require aal2.
// These actions run on the admin host, so they return navigateTo(...) and never call redirect():
// see lib/action-navigation.ts for why a server-action redirect would render the employer surface.

const unavailable: FormState = { status: 'error', error: 'shell.configRequired' };
const FACTOR_ID = /^[0-9a-f-]{36}$/i;
const CODE = /^[0-9]{6}$/;

export async function signInAdmin(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const email = formText(form, 'email', 254).toLowerCase();
  const pass = typeof form.get('password') === 'string' ? (form.get('password') as string) : '';
  if (!email || !pass) return { status: 'error', error: 'auth.errors.invalidCredentials', values: { email } };
  const { error } = await supabase.auth.signInWithPassword({ email, password: pass });
  if (error) return { status: 'error', error: authErrorKey(error), values: { email } };
  const { data } = await supabase.auth.getClaims();
  const user = sessionUserFromClaims(data?.claims as Record<string, unknown> | undefined);
  if (!user || user.kind !== 'admin') {
    // Employer/candidate accounts and deactivated admins (no admin_role claim) cannot enter.
    await supabase.auth.signOut({ scope: 'local' });
    logger.warn('admin.sign_in_refused', { kind: user?.kind ?? 'none' });
    return { status: 'error', error: 'admin.auth.notAdmin', values: { email } };
  }
  // Enrolment or the code challenge, whichever applies: /mfa decides from the account's factors.
  return navigateTo('/mfa');
}

/** Starts TOTP enrolment: clears abandoned unverified factors, then returns the QR code + secret. */
export async function enrollMfa(): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const { data: factors, error: listErr } = await supabase.auth.mfa.listFactors();
  if (listErr) return { status: 'error', error: authErrorKey(listErr) };
  if (factors.totp.length > 0) return navigateTo('/mfa');
  for (const f of factors.all.filter((x) => x.status === 'unverified')) {
    await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: `Samarth Hire admin ${new Date().toISOString().slice(0, 16)}`,
  });
  if (error || !data) {
    logger.warn('admin.mfa_enroll_failed', { code: error?.code });
    return { status: 'error', error: error ? authErrorKey(error) : 'errors.unknown' };
  }
  return {
    status: 'success',
    data: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret },
  };
}

/** Verifies a TOTP code for enrolment or for this sign-in; success upgrades the session to aal2. */
export async function verifyMfa(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const factorId = formText(form, 'factorId', 64);
  const code = formText(form, 'code', 10).replace(/\s+/g, '');
  const keep = {
    factorId,
    qr: formText(form, 'qr', 20000),
    secret: formText(form, 'secret', 200),
  };
  if (!FACTOR_ID.test(factorId)) return { status: 'error', error: 'errors.unknown' };
  if (!CODE.test(code)) return { status: 'error', fields: { code: 'admin.mfa.codeFormat' }, values: keep };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) {
    logger.warn('admin.mfa_verify_failed', { code: error.code });
    const key = authErrorKey(error);
    return {
      status: 'error',
      ...(key === 'errors.rate_limited' ? { error: key } : { fields: { code: 'auth.errors.mfaInvalid' } }),
      values: keep,
    };
  }
  return navigateTo('/');
}
