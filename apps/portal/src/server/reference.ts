import 'server-only';
import { cache } from 'react';
import type { Locale } from '@samarth/i18n';
import type { TaxonomyKind } from '@samarth/shared';
import { getLocale } from '@/i18n/server';
import { userClient } from './supabase';

// Admin-managed reference data (sectors, categories, launch localities, vocabularies), read through
// RLS (active rows only) and labelled in the user's language with English fallback.

export interface RefOption {
  value: string;
  label: string;
}

const label = (locale: Locale, en: string, te: string | null) =>
  locale === 'te' && te ? te : en;

export const getSectors = cache(async (): Promise<RefOption[]> => {
  const [supabase, locale] = [await userClient(), await getLocale()];
  if (!supabase) return [];
  const { data } = await supabase
    .from('sectors')
    .select('id, label_en, label_te')
    .eq('is_active', true)
    .order('sort_order');
  return (data ?? []).map((r) => ({ value: r.id, label: label(locale, r.label_en, r.label_te) }));
});

export interface CategoryOption extends RefOption {
  sectorId: string;
}

export const getCategories = cache(async (): Promise<CategoryOption[]> => {
  const [supabase, locale] = [await userClient(), await getLocale()];
  if (!supabase) return [];
  const { data } = await supabase
    .from('job_categories')
    .select('id, sector_id, label_en, label_te')
    .eq('is_active', true)
    .order('sort_order');
  return (data ?? []).map((r) => ({
    value: r.id,
    sectorId: r.sector_id,
    label: label(locale, r.label_en, r.label_te),
  }));
});

export interface LocalityOption extends RefOption {
  pincode: string | null;
}

/** Active localities of active launch cities only (D-51); RLS hides inactive rows. */
export const getLaunchLocalities = cache(async (): Promise<LocalityOption[]> => {
  const [supabase, locale] = [await userClient(), await getLocale()];
  if (!supabase) return [];
  const { data } = await supabase
    .from('localities')
    .select('id, name_en, name_te, pincode, sort_order, cities!inner(is_launch_city, is_active)')
    .eq('is_active', true)
    .eq('cities.is_launch_city', true)
    .eq('cities.is_active', true)
    .order('sort_order')
    .order('name_en');
  return (data ?? []).map((r) => ({
    value: r.id,
    label: label(locale, r.name_en, r.name_te),
    pincode: r.pincode,
  }));
});

export const getTaxonomy = cache(async (kind: TaxonomyKind): Promise<RefOption[]> => {
  const [supabase, locale] = [await userClient(), await getLocale()];
  if (!supabase) return [];
  const { data } = await supabase
    .from('taxonomy_options')
    .select('code, label_en, label_te')
    .eq('kind', kind)
    .eq('is_active', true)
    .order('sort_order');
  return (data ?? []).map((r) => ({ value: r.code, label: label(locale, r.label_en, r.label_te) }));
});

/** Label lookup for ids/codes shown in tables. */
export function labelOf(options: readonly RefOption[], value: string | null | undefined): string {
  if (!value) return '—';
  return options.find((o) => o.value === value)?.label ?? value;
}
