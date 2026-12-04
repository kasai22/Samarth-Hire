// Referral link landing (samarth://r/{CODE}): keeps the code for the onboarding referral step, then
// hands over to the gate (Welcome when signed out, onboarding, or Home). Reachable in every state.
import { Redirect, useLocalSearchParams } from 'expo-router';

import { savePendingReferral } from '@/lib/referral-link';

export default function ReferralLinkScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  savePendingReferral(code);
  return <Redirect href="/" />;
}
