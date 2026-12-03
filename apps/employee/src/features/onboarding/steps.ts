// Onboarding step order (brief §3, D-66). Language, mobile and OTP happen before sign-in; these are
// the signed-in profile steps. Progress is stored as candidate_profiles.onboarding_step.
import type { OnboardingStep } from '@/lib/api';

export const PROFILE_STEPS = [
  'personal',
  'location',
  'education',
  'preferences',
  'experience',
  'salary',
  'cv',
  'referral',
] as const satisfies readonly OnboardingStep[];

export type ProfileStep = (typeof PROFILE_STEPS)[number];

const ORDER: readonly OnboardingStep[] = [...PROFILE_STEPS, 'review', 'done'];

export function stepIndex(step: OnboardingStep): number {
  return ORDER.indexOf(step);
}

/** The screen after `step`: the next profile step, or Review after the last one. */
export function nextStep(step: ProfileStep): ProfileStep | 'review' {
  const i = PROFILE_STEPS.indexOf(step);
  return i + 1 < PROFILE_STEPS.length ? PROFILE_STEPS[i + 1]! : 'review';
}

/** Progress only moves forward: editing an earlier step from Review never sends the user back. */
export function furthest(a: OnboardingStep, b: OnboardingStep): OnboardingStep {
  return stepIndex(a) >= stepIndex(b) ? a : b;
}

/** Where to resume a half-finished onboarding. */
export function resumeHref(step: OnboardingStep): `/onboarding/${ProfileStep | 'review'}` {
  return step === 'done' ? '/onboarding/review' : `/onboarding/${step}`;
}

/** "Step n of 8" for the Stepper. */
export function stepNumber(step: ProfileStep): { current: number; total: number } {
  return { current: PROFILE_STEPS.indexOf(step) + 1, total: PROFILE_STEPS.length };
}
