// Section editor (E-14): the onboarding form for that section in edit mode — no Stepper, "Save
// changes", back to My Profile. The same validation and server rules apply.
import { Redirect, useLocalSearchParams } from 'expo-router';
import type { ComponentType } from 'react';

import EducationStep from '@/features/onboarding/forms/education';
import ExperienceStep from '@/features/onboarding/forms/experience';
import LocationStep from '@/features/onboarding/forms/location';
import PersonalStep from '@/features/onboarding/forms/personal';
import PreferencesStep from '@/features/onboarding/forms/preferences';
import SalaryStep from '@/features/onboarding/forms/salary';
import { StepModeContext } from '@/features/onboarding/hooks';
import type { EditableSection } from '@/features/onboarding/ProfileSections';

const FORMS: Record<EditableSection, ComponentType> = {
  personal: PersonalStep,
  location: LocationStep,
  education: EducationStep,
  preferences: PreferencesStep,
  experience: ExperienceStep,
  salary: SalaryStep,
};

export default function EditSection() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const Form = FORMS[section as EditableSection];
  if (!Form) return <Redirect href="/profile" />;
  return (
    <StepModeContext value="edit">
      <Form />
    </StepModeContext>
  );
}
