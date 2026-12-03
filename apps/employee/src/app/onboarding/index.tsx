// Resume: someone who closed the app midway continues at the step saved in the database.
import { Redirect } from 'expo-router';

import { resumeHref } from '@/features/onboarding/steps';
import { useSession } from '@/lib/session';

export default function OnboardingResume() {
  const { gate } = useSession();
  return <Redirect href={resumeHref(gate.kind === 'onboarding' ? gate.step : 'personal')} />;
}
