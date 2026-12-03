// Profile onboarding (brief §3, screens 6–14). Only reachable while the gate is 'onboarding'.
import { Stack } from 'expo-router';

import { useTheme } from '@/providers/AppProviders';

export default function OnboardingLayout() {
  const { color } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.surfaceCanvas } }}
    />
  );
}
