'use server';

import { revalidatePath } from 'next/cache';
import { formBool, formText, type FormState } from '@/lib/forms';
import {
  packageFieldErrors,
  parseExpiryMonths,
  parseReminderDays,
  percentToBps,
  rupeesToPaise,
  wholeOrUndefined,
} from '@/lib/admin-packages';
import { adminActionContext, isRefused } from '@/server/admin';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

// Price list changes (brief §9): admin_update_package checks packages.manage (aal2), validates every
// value, keeps past orders on their snapshot and audits before/after with the reason.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updatePackage(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await adminActionContext();
  if (isRefused(admin)) return admin;
  const supabase = await userClient();
  if (!supabase) return { status: 'error', error: 'shell.configRequired' };
  const id = formText(form, 'packageId', 64);
  if (!UUID.test(id)) return { status: 'error', error: 'errors.unknown' };
  const fields: Record<string, string> = {};
  const p: Record<string, unknown> = {
    name_en: formText(form, 'nameEn', 80),
    name_te: formText(form, 'nameTe', 80),
    description_en: formText(form, 'descriptionEn', 300),
    description_te: formText(form, 'descriptionTe', 300),
    is_active: formBool(form, 'isActive'),
    is_purchasable: formBool(form, 'isPurchasable'),
  };
  if (form.has('price')) {
    const v = rupeesToPaise(formText(form, 'price', 20));
    if (v === null) fields.price = 'validation.outOfRange';
    else p.price_paise = v;
  }
  if (form.has('gst')) {
    const v = percentToBps(formText(form, 'gst', 10));
    if (v === null) fields.gst = 'validation.outOfRange';
    else p.tax_rate_bps = v;
  }
  for (const [name, key] of [
    ['validityDays', 'validity_days'],
    ['featuredDays', 'featured_days'],
    ['credits', 'credits'],
    ['creditValidityDays', 'credit_validity_days'],
  ] as const) {
    if (!form.has(name)) continue;
    const v = wholeOrUndefined(formText(form, name, 10));
    if (Number.isNaN(v)) fields[name] = 'validation.outOfRange';
    else if (v !== undefined) p[key] = v;
  }
  const values = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  if (Object.keys(fields).length) return { status: 'error', fields, values };

  const { data, error } = await supabase.rpc('admin_update_package', {
    p_package: id,
    p,
    p_reason: formText(form, 'reason', 500),
  });
  if (error) {
    logger.error('admin.package_update_failed', { code: error.code });
    return { status: 'error', error: error.code === '42501' ? 'admin.errors.forbidden' : 'errors.unknown', values };
  }
  const r = data as { ok: boolean; error?: string; fields?: Record<string, string> };
  if (!r.ok) {
    return { status: 'error', fields: packageFieldErrors(r.fields), error: r.error === 'validation' ? undefined : 'errors.unknown', values };
  }
  revalidatePath('/admin/packages');
  return { status: 'success', message: 'admin.packages.saved' };
}

/** Credit expiry months and reminder days (D-100); admin_update_credit_policy re-checks packages.manage (aal2). */
export async function updateCreditPolicy(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await adminActionContext();
  if (isRefused(admin)) return admin;
  const supabase = await userClient();
  if (!supabase) return { status: 'error', error: 'shell.configRequired' };
  const values = { months: formText(form, 'months', 10), reminderDays: formText(form, 'reminderDays', 40) };
  const months = parseExpiryMonths(values.months);
  const days = parseReminderDays(values.reminderDays);
  const fields: Record<string, string> = {};
  if (months === null) fields.months = 'validation.outOfRange';
  if (days === null) fields.reminderDays = 'validation.outOfRange';
  if (Object.keys(fields).length) return { status: 'error', fields, values };
  const { data, error } = await supabase.rpc('admin_update_credit_policy', {
    p: { months, reminder_days: days },
    p_reason: formText(form, 'reason', 500),
  });
  if (error) {
    logger.error('admin.credit_policy_update_failed', { code: error.code });
    return { status: 'error', error: error.code === '42501' ? 'admin.errors.forbidden' : 'errors.unknown', values };
  }
  const r = data as { ok: boolean; fields?: Record<string, string> };
  if (!r.ok) {
    const f = r.fields ?? {};
    return {
      status: 'error',
      fields: {
        ...(f.reason ? { reason: 'validation.required' } : {}),
        ...(f.months ? { months: 'validation.outOfRange' } : {}),
        ...(f.reminder_days ? { reminderDays: 'validation.outOfRange' } : {}),
      },
      values,
    };
  }
  revalidatePath('/admin/packages');
  return { status: 'success', message: 'admin.packages.policy.saved' };
}
