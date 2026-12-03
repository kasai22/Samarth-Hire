// Screen 14 — Review: everything entered, each section editable. "Finish" asks the server to
// complete onboarding; the server re-checks every required field (D-65).
import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useSession } from '@/lib/session';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { ProfileSections } from '@/features/onboarding/ProfileSections';
import { WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import type { ProfileStep } from '@/features/onboarding/steps';
import { FormScreen } from '@/ui/chrome';
import { Banner, Button } from '@/ui/primitives';

/** Server field name → step that collects it. */
const FIELD_STEP: Record<string, ProfileStep> = {
  full_name: 'personal',
  age_confirmation: 'personal',
  locality: 'location',
  education: 'education',
  preferred_category: 'preferences',
  experience: 'experience',
  availability: 'salary',
};

function ReviewBody({ profile, reference }: StepData) {
  const t = useTranslations();
  const message = useErrorMessage();
  const { refreshGate } = useSession();
  const finish = useMutation({
    mutationFn: api.completeOnboarding,
    onSuccess: async () => {
      api.track('onboarding_completed', { has_cv: !!profile.cv, referred: !!profile.referral });
      // The gate turns 'ready' and the root layout opens the completion screen.
      await refreshGate();
    },
    // The server found a missing field (e.g. cleared elsewhere): take the user straight to it.
    onError: async (err) => {
      if ((err as api.ApiError).code !== 'profile_incomplete') return;
      const status = await api.fetchProfileStatus().catch(() => null);
      const step = status?.missing.map((f) => FIELD_STEP[f]).find(Boolean);
      if (step) router.push({ pathname: `/onboarding/${step}`, params: { from: 'review' } });
    },
  });
  const missing = (finish.error as api.ApiError | null)?.code === 'profile_incomplete';

  return (
    <FormScreen
      title={t('onboarding.review.title')}
      subtitle={t('onboarding.review.subtitle')}
      onBack={router.canGoBack() ? () => router.back() : undefined}
      footer={
        <Button
          label={t('onboarding.review.finish')}
          loading={finish.isPending}
          testID="finish"
          onPress={() => finish.mutate()}
        />
      }
    >
      {finish.error ? (
        <Banner
          tone="danger"
          icon="alert-triangle"
          title={missing ? t('onboarding.review.incomplete') : message(finish.error)}
        />
      ) : null}
      <ProfileSections
        profile={profile}
        reference={reference}
        onEdit={(step) =>
          router.push({ pathname: `/onboarding/${step}`, params: { from: 'review' } })
        }
      />
    </FormScreen>
  );
}

export default function ReviewStep() {
  return <WithProfileData>{(d) => <ReviewBody {...d} />}</WithProfileData>;
}
