// CV manager (E-15): the onboarding CV step in edit mode — view, replace or remove; private storage.
import CvStep from '@/features/onboarding/forms/cv';
import { StepModeContext } from '@/features/onboarding/hooks';

export default function CvManager() {
  return (
    <StepModeContext value="edit">
      <CvStep />
    </StepModeContext>
  );
}
