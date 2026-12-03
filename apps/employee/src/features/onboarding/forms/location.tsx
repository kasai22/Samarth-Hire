// Screen 7 — Location: state, district and city come from the launch city (only Visakhapatnam is
// live, D-51); the candidate picks a locality (searchable) and can correct the PIN code.
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useErrorMessage, useLabel, useStepSave, useSubmitLabel } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { ReadOnlyField, SelectField, TextField } from '@/ui/forms';
import { Banner, Button } from '@/ui/primitives';

function LocationForm({ profile, reference }: StepData) {
  const t = useTranslations();
  const label = useLabel();
  const message = useErrorMessage();
  const save = useStepSave('location');
  const submitLabel = useSubmitLabel();
  const [locality, setLocality] = useState<string | null>(profile.locality_id);
  const [pin, setPin] = useState(profile.pincode ?? '');
  const [submitted, setSubmitted] = useState(false);
  const city = reference.city;
  const pinError = pin && !/^[1-9]\d{5}$/.test(pin) ? t('validation.pincode') : null;
  const localityError = submitted && !locality ? t('validation.required') : null;

  return (
    <StepFrame
      step="location"
      error={save.error ? message(save.error) : null}
      footer={
        <Button
          label={submitLabel}
          loading={save.isPending}
          disabled={!city}
          testID="continue"
          onPress={() => {
            setSubmitted(true);
            if (!locality || pinError) return;
            save.mutate(() => api.updateProfile({ locality_id: locality, pincode: pin || null }));
          }}
        />
      }
    >
      {!city ? (
        <Banner tone="warning" icon="alert-triangle" title={t('onboarding.location.noCity')} />
      ) : null}
      {city ? (
        <>
          <ReadOnlyField label={t('onboarding.location.state')} value={city.state} />
          <ReadOnlyField
            label={t('onboarding.location.district')}
            value={city.district ?? label(city)}
          />
          <ReadOnlyField label={t('onboarding.location.city')} value={label(city)} />
        </>
      ) : null}
      <SelectField
        label={t('onboarding.location.locality')}
        placeholder={t('onboarding.location.localityPlaceholder')}
        options={reference.localities.map((l) => ({
          value: l.id,
          label: label(l),
          hint: l.pincode ?? undefined,
        }))}
        value={locality}
        onChange={(id) => {
          setLocality(id);
          const pc = reference.localities.find((l) => l.id === id)?.pincode;
          if (pc) setPin(pc);
        }}
        error={localityError}
        required
        testID="locality"
      />
      <TextField
        label={t('onboarding.location.pincode')}
        value={pin}
        onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        maxLength={6}
        helper={t('onboarding.location.pincodeHelper')}
        error={pinError}
        optional
      />
      <Banner tone="info" icon="map-pin" title={t('onboarding.location.launchNote')} />
    </StepFrame>
  );
}

export default function LocationStep() {
  return <WithProfileData>{(d) => <LocationForm {...d} />}</WithProfileData>;
}
