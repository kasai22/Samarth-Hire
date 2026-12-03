// Data hooks shared by the onboarding steps (and, in S2, the profile editors).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useLocale } from '@/providers/AppProviders';
import { furthest, nextStep, type ProfileStep } from './steps';

export const PROFILE_KEY = ['profile'] as const;
export const REFERENCE_KEY = ['reference'] as const;

export function useProfile() {
  return useQuery({ queryKey: PROFILE_KEY, queryFn: api.fetchProfile });
}

export function useReferenceData() {
  return useQuery({
    queryKey: REFERENCE_KEY,
    queryFn: api.fetchReferenceData,
    staleTime: 60 * 60_000,
  });
}

/** Label in the current language, falling back to English (labels come from admin-managed data). */
export function useLabel() {
  const { locale } = useLocale();
  return useCallback(
    (o: {
      label_en?: string;
      label_te?: string | null;
      name_en?: string;
      name_te?: string | null;
    }) => (locale === 'te' ? (o.label_te ?? o.name_te) : null) || o.label_en || o.name_en || '',
    [locale],
  );
}

/** Turns an ApiError into a translated, actionable message. */
export function useErrorMessage() {
  const t = useTranslations('errors');
  return useCallback(
    (err: unknown) => {
      const code = (err as api.ApiError | undefined)?.code ?? 'unknown';
      return t.has(code) ? t(code) : t('unknown');
    },
    [t],
  );
}

/**
 * Saves one step and moves on. `save` performs the step's writes; afterwards the stored progress
 * advances (never backwards) and the user goes to the next step, or back to Review when they came
 * from there.
 */
export function useStepSave(step: ProfileStep) {
  const queryClient = useQueryClient();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const profile = queryClient.getQueryData<api.Profile>(PROFILE_KEY);
  return useMutation({
    mutationFn: async (save: () => Promise<void>) => {
      await save();
      const target = furthest(profile?.onboarding_step ?? step, nextStep(step));
      if (target !== profile?.onboarding_step) await api.updateProfile({ onboarding_step: target });
      api.track('onboarding_step_completed', { step });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: PROFILE_KEY });
      if (from === 'review') router.dismissTo('/onboarding/review');
      else router.push(`/onboarding/${nextStep(step)}`);
    },
  });
}
