'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { companyProfileSchema, normalizeIndianMobile } from '@samarth/shared';
import { authErrorKey } from '@/lib/auth-errors';
import {
  dbFieldErrors,
  echoValues,
  formText,
  zodFieldErrors,
  type FormState,
} from '@/lib/forms';
import { companyFormToPayload, readCompanyForm } from '@/lib/company-form';
import { getEmployerContext } from '@/server/employer';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

const unavailable: FormState = { status: 'error', error: 'shell.configRequired' };

/** Creates the company during onboarding, or saves edits (company.manage, enforced in SQL). */
export async function saveCompanyProfile(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  await getEmployerContext();
  const values = echoValues(form);
  const parsed = companyProfileSchema.safeParse(readCompanyForm(form));
  if (!parsed.success) return { status: 'error', fields: zodFieldErrors(parsed.error), values };
  const { data, error } = await supabase.rpc('save_company_profile', {
    p: companyFormToPayload(parsed.data),
  });
  if (error) {
    logger.error('company.save_failed', { code: error.code });
    return { status: 'error', error: 'errors.unknown', values };
  }
  const r = data as { ok: boolean; created?: boolean; error?: string; fields?: Record<string, string> };
  if (!r.ok) {
    if (r.error === 'validation') return { status: 'error', fields: dbFieldErrors(r.fields), values };
    return { status: 'error', error: r.error === 'forbidden' ? 'employer.errors.forbidden' : 'errors.unknown', values };
  }
  revalidatePath('/', 'layout');
  if (r.created) redirect('/dashboard?welcome=1');
  return { status: 'success', message: 'employer.company.saved' };
}

const LOGO_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const LOGO_MAX_BYTES = 1024 * 1024;

/** Uploads a logo into the company's folder (storage RLS: company.manage) and links it. */
export async function uploadCompanyLogo(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const ctx = await getEmployerContext();
  if (!ctx.company) return { status: 'error', error: 'employer.errors.forbidden' };
  const file = form.get('logo');
  if (!(file instanceof File) || file.size === 0) return { status: 'error', fields: { logo: 'validation.required' } };
  const ext = LOGO_TYPES[file.type];
  if (!ext) return { status: 'error', fields: { logo: 'employer.company.logoType' } };
  if (file.size > LOGO_MAX_BYTES) return { status: 'error', fields: { logo: 'employer.company.logoSize' } };
  const path = `${ctx.company.id}/logo-${randomUUID()}.${ext}`;
  const { error: upErr } = await supabase.storage
    .from('company-logos')
    .upload(path, file, { contentType: file.type, upsert: false });
  if (upErr) {
    logger.warn('company.logo_upload_failed', { message: upErr.message });
    return { status: 'error', error: 'employer.errors.forbidden' };
  }
  const { data, error } = await supabase.rpc('set_company_logo', { p_path: path });
  if (error || !(data as { ok: boolean }).ok) {
    await supabase.storage.from('company-logos').remove([path]);
    return { status: 'error', error: 'errors.unknown' };
  }
  if (ctx.company.logo_path) await supabase.storage.from('company-logos').remove([ctx.company.logo_path]);
  revalidatePath('/company');
  return { status: 'success', message: 'employer.company.logoSaved' };
}

/** Submits the company for verification (D-79). Needs a verified mobile (D-77). */
export async function submitVerification(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const { data, error } = await supabase.rpc('submit_company_verification', {
    p_note: formText(form, 'note', 1000) || null,
  });
  if (error) return { status: 'error', error: 'errors.unknown' };
  const r = data as { ok: boolean; error?: string };
  if (!r.ok) return { status: 'error', error: `employer.verification.errors.${r.error ?? 'unknown'}` };
  revalidatePath('/company');
  return { status: 'success', message: 'employer.verification.submitted' };
}

/** Step 1 of mobile verification: Supabase sends an OTP to the new number (phone change). */
export async function sendMobileOtp(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  await getEmployerContext();
  const phone = normalizeIndianMobile(formText(form, 'mobile', 20));
  if (!phone) return { status: 'error', fields: { mobile: 'validation.invalidMobile' } };
  const { error } = await supabase.auth.updateUser({ phone });
  if (error) {
    return { status: 'error', error: authErrorKey(error), values: { mobile: formText(form, 'mobile', 20) } };
  }
  return { status: 'success', message: 'employer.mobile.sent', data: { phone } };
}

/** Step 2: confirms the OTP. The database marks the mobile verified from the auth change. */
export async function verifyMobileOtp(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const phone = normalizeIndianMobile(formText(form, 'phone', 20));
  const token = formText(form, 'otp', 6);
  if (!phone) return { status: 'error', fields: { mobile: 'validation.invalidMobile' } };
  if (!/^\d{6}$/.test(token)) {
    return { status: 'error', fields: { otp: 'errors.otp_invalid' }, values: { phone } };
  }
  const { error } = await supabase.auth.verifyOtp({ phone, token, type: 'phone_change' });
  if (error) return { status: 'error', error: authErrorKey(error), values: { phone } };
  revalidatePath('/', 'layout');
  redirect('/company?mobile=verified');
}
