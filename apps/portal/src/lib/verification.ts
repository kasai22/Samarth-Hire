// Company verification display rules (D-79). Pure; unit-tested.
import type { VerificationState } from '@samarth/shared';

export type VerificationDisplay =
  | VerificationState
  | 'suspended';

export function verificationDisplay(
  state: VerificationState,
  accountStatus: string,
): VerificationDisplay {
  return accountStatus === 'suspended' ? 'suspended' : state;
}

export const VERIFICATION_BADGE: Record<
  VerificationDisplay,
  'draft' | 'pending' | 'interview' | 'active' | 'rejected' | 'hidden'
> = {
  unverified: 'draft',
  pending: 'pending',
  under_review: 'interview',
  info_requested: 'pending',
  verified: 'active',
  rejected: 'rejected',
  suspended: 'hidden',
};

/** States from which the employer may (re)submit for verification. */
export function canSubmitVerification(state: VerificationState): boolean {
  return state === 'unverified' || state === 'rejected' || state === 'info_requested';
}

/** The verified badge is shown only for an admin-verified, active company. */
export function showsVerifiedBadge(state: VerificationState, accountStatus: string): boolean {
  return state === 'verified' && accountStatus === 'active';
}
