// "What the employer will see" (D-12): the same rows before applying (from the current profile) and
// afterwards (from the snapshot frozen with the application), so the candidate always knows what
// was shared.
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { formatPhone, formatRupees, toDisplayDate } from '@/lib/format';
import { useLabel, useReferenceData } from '@/features/onboarding/hooks';
import { SummaryRow } from '@/features/onboarding/ProfileSections';
import { useTheme } from '@/providers/AppProviders';

/** The snapshot the server will freeze, built from the profile for the confirm sheet. */
export function snapshotFromProfile(p: api.Profile): api.ApplicationSnapshot {
  return {
    full_name: p.full_name,
    mobile_e164: p.mobile_e164,
    locality_id: p.locality_id,
    education_code: p.education_code,
    experience_code: p.experience_code,
    skill_codes: p.skill_codes ?? [],
    skills_other: [],
    availability_code: p.availability_code,
    available_from: p.available_from,
    expected_salary_min: p.expected_salary_min,
    expected_salary_max: p.expected_salary_max,
    salary_period: p.salary_period,
    salary_undisclosed: false,
    cv: p.cv ? { file_id: p.cv.id, name: p.cv.original_name } : null,
  };
}

export function SharedDetails({ snapshot }: { snapshot: api.ApplicationSnapshot }) {
  const t = useTranslations('employee.apply');
  const tp = useTranslations('onboarding.salary.per');
  const { space } = useTheme();
  const label = useLabel();
  const reference = useReferenceData().data;
  const opt = (kind: keyof api.ReferenceData['options'], code: string | null) => {
    const o = code ? reference?.options[kind].find((x) => x.code === code) : undefined;
    return o ? label(o) : null;
  };
  const area = reference?.localities.find((l) => l.id === snapshot.locality_id);
  const skills = [
    ...(snapshot.skill_codes ?? []).map((c) => opt('skill', c)),
    ...(snapshot.skills_other ?? []),
  ].filter(Boolean);
  const pay =
    snapshot.expected_salary_min != null
      ? `${formatRupees(snapshot.expected_salary_min)} / ${tp(snapshot.salary_period ?? 'month')}`
      : snapshot.salary_undisclosed
        ? t('payPrivate')
        : null;
  const joins =
    snapshot.availability_code === 'other_date'
      ? toDisplayDate(snapshot.available_from)
      : opt('availability', snapshot.availability_code);

  return (
    <View style={{ gap: space[3] }} testID="shared-details">
      <SummaryRow label={t('name')} value={snapshot.full_name} />
      <SummaryRow label={t('mobile')} value={formatPhone(snapshot.mobile_e164)} />
      <SummaryRow label={t('area')} value={area ? label(area) : null} />
      <SummaryRow label={t('education')} value={opt('education', snapshot.education_code)} />
      <SummaryRow
        label={t('experience')}
        value={opt('experience_band', snapshot.experience_code)}
      />
      {skills.length ? <SummaryRow label={t('skills')} value={skills.join(', ')} /> : null}
      <SummaryRow label={t('expectedPay')} value={pay} />
      <SummaryRow label={t('availability')} value={joins} />
      <SummaryRow label={t('cv')} value={snapshot.cv?.name ?? t('noCv')} />
    </View>
  );
}
