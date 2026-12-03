// Signed-out journey: Welcome → Language → Mobile number → OTP (brief §3, screens 2–5).
import { Stack } from 'expo-router';

import { useTheme } from '@/providers/AppProviders';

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
