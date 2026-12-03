// Screen 9 — Job preferences: 1–5 categories (required), role, employment types and preferred
// working areas (optional).
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useErrorMessage, useLabel, useStepSave, useSubmitLabel } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { ChipGroup, SelectField, TextField } from '@/ui/forms';
import { Button } from '@/ui/primitives';

const MAX_CATEGORIES = 5;

function PreferencesForm({ profile, reference }: StepData) {
  const t = useTranslations();
  const label = useLabel();
  const message = useErrorMessage();
  const save = useStepSave('preferences');
  const submitLabel = useSubmitLabel();
  const [categories, setCategories] = useState<string[]>(profile.preferred_category_ids);
  const [role, setRole] = useState(profile.preferred_role ?? '');
  const [types, setTypes] = useState<string[]>(profile.employment_type_codes ?? []);
  const [areas, setAreas] = useState<string[]>(profile.preferred_locality_ids ?? []);
  const [submitted, setSubmitted] = useState(false);
  const sectorName = (id: string) => {
    const s = reference.sectors.find((x) => x.id === id);
    return s ? label(s) : undefined;
  };

  return (
    <StepFrame
      step="preferences"
      error={save.error ? message(save.error) : null}
      footer={
        <Button
          label={submitLabel}
          loading={save.isPending}
          testID="continue"
          onPress={() => {
            setSubmitted(true);
            if (categories.length === 0) return;
            save.mutate(async () => {
              await api.setPreferredCategories(categories);
              await api.updateProfile({
                preferred_role: role.trim() || null,
                employment_type_codes: types,
                preferred_locality_ids: areas,
              });
            });
          }}
        />
      }
    >
      <SelectField
        label={t('onboarding.preferences.categories')}
        placeholder={t('onboarding.preferences.categoriesPlaceholder')}
        options={reference.categories.map((c) => ({
          value: c.id,
          label: label(c),
          hint: sectorName(c.sector_id),
        }))}
        values={categories}
        onChangeMany={setCategories}
        max={MAX_CATEGORIES}
        error={submitted && categories.length === 0 ? t('validation.atLeastOne') : null}
        required
        testID="categories"
      />
      <TextField
        label={t('onboarding.preferences.role')}
        placeholder={t('onboarding.preferences.rolePlaceholder')}
        value={role}
        onChangeText={setRole}
        maxLength={80}
        optional
      />
      <ChipGroup
        label={t('onboarding.preferences.employmentType')}
        options={reference.options.employment_type.map((o) => ({ value: o.code, label: label(o) }))}
        values={types}
        onChange={setTypes}
        optional
      />
      <SelectField
        label={t('onboarding.preferences.areas')}
        placeholder={t('onboarding.preferences.areasPlaceholder')}
        options={reference.localities.map((l) => ({
          value: l.id,
          label: label(l),
          hint: l.pincode ?? undefined,
        }))}
        values={areas}
        onChangeMany={setAreas}
        max={5}
        optional
      />
    </StepFrame>
  );
}

export default function PreferencesStep() {
  return <WithProfileData>{(d) => <PreferencesForm {...d} />}</WithProfileData>;
}
