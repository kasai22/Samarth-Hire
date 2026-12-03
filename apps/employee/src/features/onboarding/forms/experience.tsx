// Screen 10 — Work experience: fresher or experienced. Freshers skip all previous-job fields
// (the database also clears them). Skills are optional for everyone.
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useErrorMessage, useLabel, useStepSave, useSubmitLabel } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { ChipGroup, ChoiceGroup, SelectField, TextField } from '@/ui/forms';
import { Button } from '@/ui/primitives';

function ExperienceForm({ profile, reference }: StepData) {
  const t = useTranslations();
  const label = useLabel();
  const message = useErrorMessage();
  const save = useStepSave('experience');
  const submitLabel = useSubmitLabel();
  const initialKind =
    profile.experience_code == null
      ? null
      : profile.experience_code === 'fresher'
        ? 'fresher'
        : 'experienced';
  const [kind, setKind] = useState<'fresher' | 'experienced' | null>(initialKind);
  const [band, setBand] = useState<string | null>(
    profile.experience_code !== 'fresher' ? profile.experience_code : null,
  );
  const [years, setYears] = useState(
    profile.experience_years != null ? String(profile.experience_years) : '',
  );
  const [title, setTitle] = useState(profile.previous_job_title ?? '');
  const [sector, setSector] = useState<string | null>(profile.previous_sector_id);
  const [skills, setSkills] = useState<string[]>(profile.skill_codes ?? []);
  const [submitted, setSubmitted] = useState(false);
  const bands = reference.options.experience_band.filter((o) => o.code !== 'fresher');
  const yearsNum = years.trim() === '' ? null : Number(years);
  const yearsError =
    yearsNum != null && (!Number.isFinite(yearsNum) || yearsNum < 0 || yearsNum > 60)
      ? t('onboarding.experience.yearsInvalid')
      : null;

  return (
    <StepFrame
      step="experience"
      error={save.error ? message(save.error) : null}
      footer={
        <Button
          label={submitLabel}
          loading={save.isPending}
          testID="continue"
          onPress={() => {
            setSubmitted(true);
            if (!kind || (kind === 'experienced' && !band) || yearsError) return;
            save.mutate(() =>
              api.updateProfile(
                kind === 'fresher'
                  ? {
                      experience_code: 'fresher',
                      experience_years: null,
                      previous_job_title: null,
                      previous_sector_id: null,
                      skill_codes: skills,
                    }
                  : {
                      experience_code: band,
                      experience_years: yearsNum,
                      previous_job_title: title.trim() || null,
                      previous_sector_id: sector,
                      skill_codes: skills,
                    },
              ),
            );
          }}
        />
      }
    >
      <ChoiceGroup
        label={t('onboarding.experience.kind')}
        options={[
          {
            value: 'fresher',
            label: t('onboarding.experience.fresher'),
            description: t('onboarding.experience.fresherHint'),
          },
          {
            value: 'experienced',
            label: t('onboarding.experience.experienced'),
            description: t('onboarding.experience.experiencedHint'),
          },
        ]}
        value={kind}
        onChange={setKind}
        error={submitted && !kind ? t('validation.required') : null}
        required
      />
      {kind === 'experienced' ? (
        <>
          <ChoiceGroup
            label={t('onboarding.experience.band')}
            options={bands.map((o) => ({ value: o.code, label: label(o) }))}
            value={band}
            onChange={setBand}
            error={submitted && !band ? t('validation.required') : null}
            required
          />
          <TextField
            label={t('onboarding.experience.years')}
            value={years}
            onChangeText={(v) => setYears(v.replace(/[^\d.]/g, '').slice(0, 4))}
            keyboardType="decimal-pad"
            error={yearsError}
            optional
          />
          <TextField
            label={t('onboarding.experience.previousTitle')}
            placeholder={t('onboarding.experience.previousTitlePlaceholder')}
            value={title}
            onChangeText={setTitle}
            maxLength={80}
            optional
          />
          <SelectField
            label={t('onboarding.experience.previousIndustry')}
            placeholder={t('onboarding.experience.previousIndustryPlaceholder')}
            options={reference.sectors.map((s) => ({ value: s.id, label: label(s) }))}
            value={sector}
            onChange={setSector}
            optional
          />
        </>
      ) : null}
      <ChipGroup
        label={t('onboarding.experience.skills')}
        helper={t('onboarding.experience.skillsHelper')}
        options={reference.options.skill.map((o) => ({ value: o.code, label: label(o) }))}
        values={skills}
        onChange={setSkills}
        max={30}
        optional
      />
    </StepFrame>
  );
}

export default function ExperienceStep() {
  return <WithProfileData>{(d) => <ExperienceForm {...d} />}</WithProfileData>;
}
