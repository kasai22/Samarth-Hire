// Screen 14 — Review: everything entered, each section editable. "Finish" asks the server to
// complete onboarding; the server re-checks every required field (D-65).
import { useMutation } from '@tanstack/react-query';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { formatRupees, toDisplayDate } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useErrorMessage, useLabel } from '@/features/onboarding/hooks';
import { WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import type { ProfileStep } from '@/features/onboarding/steps';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { Section } from '@/ui/forms';
import { Banner, Button, Text } from '@/ui/primitives';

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

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  const t = useTranslations('onboarding.review');
  const { space } = useTheme();
  return (
    <View
      style={{ gap: space[1] }}
      accessible
      accessibilityLabel={`${label}: ${value || t('notAdded')}`}
    >
      <Text variant="caption" tone="inkMuted">
        {label}
      </Text>
      <Text variant="body" tone={value ? 'ink' : 'inkSubtle'}>
        {value || t('notAdded')}
      </Text>
    </View>
  );
}

function ReviewBody({ profile, reference }: StepData) {
  const t = useTranslations();
  const label = useLabel();
  const message = useErrorMessage();
  const { refreshGate } = useSession();
  const opt = (kind: keyof api.ReferenceData['options'], code: string | null) => {
    const o = code ? reference.options[kind].find((x) => x.code === code) : undefined;
    return o ? label(o) : null;
  };
  const opts = (kind: keyof api.ReferenceData['options'], codes: string[] | null) =>
    (codes ?? [])
      .map((c) => opt(kind, c))
      .filter(Boolean)
      .join(', ') || null;
  const loc = (id: string | null) => {
    const l = reference.localities.find((x) => x.id === id);
    return l ? label(l) : null;
  };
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
  const edit = (step: ProfileStep) => (
    <Button
      variant="ghost"
      icon="edit"
      label={t('onboarding.review.edit')}
      onPress={() => router.push({ pathname: `/onboarding/${step}`, params: { from: 'review' } })}
    />
  );
  const missing = (finish.error as api.ApiError | null)?.code === 'profile_incomplete';
  const salary =
    profile.expected_salary_min != null
      ? `${formatRupees(profile.expected_salary_min)} / ${t(`onboarding.salary.per.${profile.salary_period ?? 'month'}`)}`
      : null;
  const categories = profile.preferred_category_ids
    .map((id) => reference.categories.find((c) => c.id === id))
    .filter((c): c is api.Category => !!c)
    .map(label)
    .join(', ');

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
      <Section title={t('onboarding.personal.short')} action={edit('personal')}>
        <Row label={t('onboarding.personal.fullName')} value={profile.full_name} />
        <Row label={t('onboarding.review.mobile')} value={profile.mobile_e164} />
        <Row
          label={t('onboarding.review.age')}
          value={profile.age_confirmed ? t('onboarding.review.ageYes') : null}
        />
      </Section>
      <Section title={t('onboarding.location.short')} action={edit('location')}>
        <Row
          label={t('onboarding.location.city')}
          value={reference.city ? `${label(reference.city)}, ${reference.city.state}` : null}
        />
        <Row label={t('onboarding.location.locality')} value={loc(profile.locality_id)} />
        <Row label={t('onboarding.location.pincode')} value={profile.pincode} />
      </Section>
      <Section title={t('onboarding.education.short')} action={edit('education')}>
        <Row
          label={t('onboarding.education.highest')}
          value={opt('education', profile.education_code)}
        />
        <Row
          label={t('onboarding.education.stream')}
          value={opt('education_stream', profile.education_stream_code)}
        />
        <Row label={t('onboarding.education.institution')} value={profile.institution_name} />
      </Section>
      <Section title={t('onboarding.preferences.short')} action={edit('preferences')}>
        <Row label={t('onboarding.preferences.categories')} value={categories || null} />
        <Row label={t('onboarding.preferences.role')} value={profile.preferred_role} />
        <Row
          label={t('onboarding.preferences.employmentType')}
          value={opts('employment_type', profile.employment_type_codes)}
        />
        <Row
          label={t('onboarding.preferences.areas')}
          value={(profile.preferred_locality_ids ?? []).map(loc).filter(Boolean).join(', ') || null}
        />
      </Section>
      <Section title={t('onboarding.experience.short')} action={edit('experience')}>
        <Row
          label={t('onboarding.experience.kind')}
          value={opt('experience_band', profile.experience_code)}
        />
        {profile.experience_code !== 'fresher' ? (
          <>
            <Row
              label={t('onboarding.experience.previousTitle')}
              value={profile.previous_job_title}
            />
            <Row
              label={t('onboarding.experience.previousIndustry')}
              value={(() => {
                const s = reference.sectors.find((x) => x.id === profile.previous_sector_id);
                return s ? label(s) : null;
              })()}
            />
          </>
        ) : null}
        <Row label={t('onboarding.experience.skills')} value={opts('skill', profile.skill_codes)} />
      </Section>
      <Section title={t('onboarding.salary.short')} action={edit('salary')}>
        <Row label={t('onboarding.salary.expected')} value={salary} />
        <Row
          label={t('onboarding.salary.availability')}
          value={
            profile.availability_code === 'other_date'
              ? toDisplayDate(profile.available_from)
              : opt('availability', profile.availability_code)
          }
        />
        <Row label={t('onboarding.salary.shifts')} value={opts('shift', profile.shift_codes)} />
      </Section>
      <Section title={t('onboarding.cv.short')} action={edit('cv')}>
        <Row label={t('onboarding.cv.short')} value={profile.cv?.original_name ?? null} />
      </Section>
      <Section
        title={t('onboarding.referral.short')}
        action={profile.referral ? undefined : edit('referral')}
      >
        <Row
          label={t('onboarding.referral.code')}
          value={profile.referral ? t('onboarding.referral.applied') : null}
        />
      </Section>
    </FormScreen>
  );
}

export default function ReviewStep() {
  return <WithProfileData>{(d) => <ReviewBody {...d} />}</WithProfileData>;
}
