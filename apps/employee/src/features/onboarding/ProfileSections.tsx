// The profile, grouped by onboarding section, with an Edit action per section. Shown on the
// onboarding Review screen and on My Profile (S2), so both always describe the profile the same way.
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { formatPhone, formatRupees, toDisplayDate } from '@/lib/format';
import { useTheme } from '@/providers/AppProviders';
import { Section } from '@/ui/forms';
import { Button, Text } from '@/ui/primitives';
import { useLabel } from './hooks';
import type { StepData } from './StepScreen';
import type { ProfileStep } from './steps';

export function SummaryRow({ label, value }: { label: string; value: string | null | undefined }) {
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

/** Sections that can be edited after onboarding (the CV and referral code have their own screens). */
export const EDITABLE_SECTIONS = [
  'personal',
  'location',
  'education',
  'preferences',
  'experience',
  'salary',
] as const satisfies readonly ProfileStep[];
export type EditableSection = (typeof EDITABLE_SECTIONS)[number];

export function ProfileSections({
  profile,
  reference,
  onEdit,
  sections,
}: StepData & {
  onEdit: (step: ProfileStep) => void;
  /** Which sections to show, in order. Defaults to every onboarding section. */
  sections?: readonly ProfileStep[];
}) {
  const t = useTranslations();
  const label = useLabel();
  const show = (s: ProfileStep) => (sections ?? ALL).includes(s);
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
  const edit = (step: ProfileStep) => (
    <Button
      variant="ghost"
      icon="edit"
      label={t('onboarding.review.edit')}
      accessibilityLabel={`${t('onboarding.review.edit')}: ${t(`onboarding.${step}.short`)}`}
      onPress={() => onEdit(step)}
    />
  );
  const salary =
    profile.expected_salary_min != null
      ? `${formatRupees(profile.expected_salary_min)} / ${t(`onboarding.salary.per.${profile.salary_period ?? 'month'}`)}`
      : null;
  const categories = profile.preferred_category_ids
    .map((id) => reference.categories.find((c) => c.id === id))
    .filter((c): c is api.Category => !!c)
    .map(label)
    .join(', ');
  const Row = SummaryRow;

  return (
    <>
      {show('personal') ? (
        <Section title={t('onboarding.personal.short')} action={edit('personal')}>
          <Row label={t('onboarding.personal.fullName')} value={profile.full_name} />
          <Row label={t('onboarding.review.mobile')} value={formatPhone(profile.mobile_e164)} />
          <Row
            label={t('onboarding.review.age')}
            value={profile.age_confirmed ? t('onboarding.review.ageYes') : null}
          />
        </Section>
      ) : null}
      {show('location') ? (
        <Section title={t('onboarding.location.short')} action={edit('location')}>
          <Row
            label={t('onboarding.location.city')}
            value={reference.city ? `${label(reference.city)}, ${reference.city.state}` : null}
          />
          <Row label={t('onboarding.location.locality')} value={loc(profile.locality_id)} />
          <Row label={t('onboarding.location.pincode')} value={profile.pincode} />
        </Section>
      ) : null}
      {show('education') ? (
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
      ) : null}
      {show('preferences') ? (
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
      ) : null}
      {show('experience') ? (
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
      ) : null}
      {show('salary') ? (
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
      ) : null}
      {show('cv') ? (
        <Section title={t('onboarding.cv.short')} action={edit('cv')}>
          <Row label={t('onboarding.cv.short')} value={profile.cv?.original_name ?? null} />
        </Section>
      ) : null}
      {show('referral') ? (
        <Section
          title={t('onboarding.referral.short')}
          action={profile.referral ? undefined : edit('referral')}
        >
          <Row
            label={t('onboarding.referral.code')}
            value={profile.referral ? t('onboarding.referral.applied') : null}
          />
        </Section>
      ) : null}
    </>
  );
}

const ALL: readonly ProfileStep[] = [...EDITABLE_SECTIONS, 'cv', 'referral'];
