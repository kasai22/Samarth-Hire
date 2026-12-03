// Root: providers, system bars and the root stack. Fonts are embedded at build time
// (app.json → expo-font plugin), so nothing needs to load before the first frame.
import { Stack } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppProviders, useTheme } from '@/providers/AppProviders';

function RootStack() {
  const { color } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.surfaceCanvas } }}
    />
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppProviders>
        <RootStack />
      </AppProviders>
    </SafeAreaProvider>
  );
}
