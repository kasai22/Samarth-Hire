// Profile onboarding (brief §3, screens 6–14). Only reachable while the gate is 'onboarding'.
import { Stack } from 'expo-router';

import { useTheme } from '@/providers/AppProviders';

/** A screen in this group that throws shows Try again instead of closing the app. */
export { RouteErrorBoundary as ErrorBoundary } from '@/ui/ErrorScreen';

export default function OnboardingLayout() {
  const { color } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.surfaceCanvas } }}
    />
  );
}
