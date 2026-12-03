// Screens opened from My Profile (S2): section editors, CV manager, privacy, help, delete account.
// Only reachable while the gate is 'ready' (root layout).
import { Stack } from 'expo-router';

import { useTheme } from '@/providers/AppProviders';

export default function ManageLayout() {
  const { color } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.surfaceCanvas } }}
    />
  );
}
