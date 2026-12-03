// Screen 6 — Personal: full name (required) and the 18+ confirmation (D-68). Gender and date of
// birth are intentionally not asked (PRD §7.1 data minimisation).
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useErrorMessage, useStepSave, useSubmitLabel } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { Checkbox, TextField } from '@/ui/forms';
import { Button } from '@/ui/primitives';

function PersonalForm({ profile }: StepData) {
  const t = useTranslations();
  const message = useErrorMessage();
  const save = useStepSave('personal');
  const submitLabel = useSubmitLabel();
  const [name, setName] = useState(profile.full_name ?? '');
  const [adult, setAdult] = useState(profile.age_confirmed);
  const [submitted, setSubmitted] = useState(false);
  const trimmed = name.trim().replace(/\s+/g, ' ');
  const nameError =
    submitted && !trimmed
      ? t('validation.required')
      : trimmed.length > 80
        ? t('validation.tooLong')
        : null;
  const adultError = submitted && !adult ? t('onboarding.personal.adultRequired') : null;

  return (
    <StepFrame
      step="personal"
      error={save.error ? message(save.error) : null}
      footer={
        <Button
          label={submitLabel}
          loading={save.isPending}
          testID="continue"
          onPress={() => {
            setSubmitted(true);
            if (!trimmed || trimmed.length > 80 || !adult) return;
            save.mutate(async () => {
              await api.updateProfile({ full_name: trimmed });
              if (adult !== profile.age_confirmed) await api.confirmAge(adult);
            });
          }}
        />
      }
    >
      <TextField
        label={t('onboarding.personal.fullName')}
        helper={t('onboarding.personal.fullNameHelper')}
        value={name}
        onChangeText={setName}
        autoComplete="name"
        autoCapitalize="words"
        maxLength={80}
        error={nameError}
        required
        testID="full-name"
      />
      <Checkbox
        label={t('onboarding.personal.adult')}
        checked={adult}
        onChange={setAdult}
        error={adultError}
        testID="adult"
      />
    </StepFrame>
  );
}

export default function PersonalStep() {
  return <WithProfileData>{(d) => <PersonalForm {...d} />}</WithProfileData>;
}
