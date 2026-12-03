// Screen 8 — Education: highest qualification (required), stream/trade and institution (optional).
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useErrorMessage, useLabel, useStepSave, useSubmitLabel } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { ChoiceGroup, SelectField, TextField } from '@/ui/forms';
import { Button } from '@/ui/primitives';

function EducationForm({ profile, reference }: StepData) {
  const t = useTranslations();
  const label = useLabel();
  const message = useErrorMessage();
  const save = useStepSave('education');
  const submitLabel = useSubmitLabel();
  const [education, setEducation] = useState<string | null>(profile.education_code);
  const [stream, setStream] = useState<string | null>(profile.education_stream_code);
  const [institution, setInstitution] = useState(profile.institution_name ?? '');
  const [submitted, setSubmitted] = useState(false);
  // No stream/trade below 10th (nothing to choose).
  const showStream = !!education && education !== 'none';

  return (
    <StepFrame
      step="education"
      error={save.error ? message(save.error) : null}
      footer={
        <Button
          label={submitLabel}
          loading={save.isPending}
          testID="continue"
          onPress={() => {
            setSubmitted(true);
            if (!education) return;
            save.mutate(() =>
              api.updateProfile({
                education_code: education,
                education_stream_code: showStream ? stream : null,
                institution_name: institution.trim() || null,
              }),
            );
          }}
        />
      }
    >
      <ChoiceGroup
        label={t('onboarding.education.highest')}
        options={reference.options.education.map((o) => ({ value: o.code, label: label(o) }))}
        value={education}
        onChange={setEducation}
        error={submitted && !education ? t('validation.required') : null}
        required
      />
      {showStream ? (
        <SelectField
          label={t('onboarding.education.stream')}
          placeholder={t('onboarding.education.streamPlaceholder')}
          options={reference.options.education_stream.map((o) => ({
            value: o.code,
            label: label(o),
          }))}
          value={stream}
          onChange={setStream}
          optional
          searchable={false}
        />
      ) : null}
      <TextField
        label={t('onboarding.education.institution')}
        value={institution}
        onChangeText={setInstitution}
        maxLength={120}
        autoCapitalize="words"
        optional
      />
    </StepFrame>
  );
}

export default function EducationStep() {
  return <WithProfileData>{(d) => <EducationForm {...d} />}</WithProfileData>;
}
