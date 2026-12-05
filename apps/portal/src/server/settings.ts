import 'server-only';
import { cache } from 'react';
import { parseServerEnv } from '@/lib/env';
import { logger } from './logger';
import { userClient } from './supabase';

export interface PolicyUrls {
  privacy: string | null;
  terms: string | null;
  employer_terms: string | null;
  refunds: string | null;
}
export interface SupportContact {
  email: string | null;
  phone: string | null;
  hours: string | null;
}

/** Public app settings (policy links, support contact) maintained by admins (D-44). */
export const getPublicSetting = cache(async <T,>(key: string): Promise<T | null> => {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data } = await supabase.from('app_settings').select('value').eq('key', key).maybeSingle();
  return (data?.value as T | undefined) ?? null;
});

const httpUrl = (v: unknown) => (typeof v === 'string' && /^https?:\/\//.test(v) ? v : null);

export async function getPolicyUrls(): Promise<PolicyUrls> {
  const v = (await getPublicSetting<Record<string, unknown>>('policy.urls')) ?? {};
  return {
    privacy: httpUrl(v.privacy),
    terms: httpUrl(v.terms),
    employer_terms: httpUrl(v.employer_terms),
    refunds: httpUrl(v.refunds),
  };
}

export interface SupportContactWithSource extends SupportContact {
  /** Where the details came from: the admin setting, the deployment environment, or nowhere yet. */
  source: 'setting' | 'environment' | 'none';
}

/** Support contact from the admin setting (D-44), else the SUPPORT_* environment variables. */
export async function getSupportContact(): Promise<SupportContactWithSource> {
  const v = (await getPublicSetting<Record<string, unknown>>('support.contact')) ?? {};
  const s = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : null);
  const fromSetting = { email: s(v.email), phone: s(v.phone), hours: s(v.hours) };
  if (fromSetting.email || fromSetting.phone) return { ...fromSetting, source: 'setting' };
  let env: { SUPPORT_EMAIL?: string; SUPPORT_PHONE?: string; SUPPORT_HOURS?: string } = {};
  try {
    env = parseServerEnv(process.env);
  } catch {
    logger.warn('support.env_invalid');
  }
  const fromEnv = { email: s(env.SUPPORT_EMAIL), phone: s(env.SUPPORT_PHONE), hours: s(env.SUPPORT_HOURS) };
  if (fromEnv.email || fromEnv.phone) return { ...fromEnv, source: 'environment' };
  return { email: null, phone: null, hours: null, source: 'none' };
}
