// Signed-out journey: Welcome → Language → Mobile number → OTP (brief §3, screens 2–5).
import { Stack } from 'expo-router';

import { useTheme } from '@/providers/AppProviders';

/** A screen in this group that throws shows Try again instead of closing the app. */
export { RouteErrorBoundary as ErrorBoundary } from '@/ui/ErrorScreen';

export const unstable_settings = { anchor: 'welcome' };

export default function AuthLayout() {
  const { color } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.surfaceCanvas } }}
    >
      <Stack.Screen name="welcome" />
      <Stack.Screen name="language" />
      <Stack.Screen name="phone" />
      <Stack.Screen name="otp" />
    </Stack>
  );
}
