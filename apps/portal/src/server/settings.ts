import 'server-only';
import { cache } from 'react';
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

export async function getSupportContact(): Promise<SupportContact> {
  const v = (await getPublicSetting<Record<string, unknown>>('support.contact')) ?? {};
  const s = (x: unknown) => (typeof x === 'string' && x.trim() ? x : null);
  return { email: s(v.email), phone: s(v.phone), hours: s(v.hours) };
}
