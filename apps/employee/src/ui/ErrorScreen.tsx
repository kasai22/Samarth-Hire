// What a screen that throws while rendering shows instead of taking the whole app down. Expo Router
// renders a route's ErrorBoundary when that route or one of its children throws; each route group
// exports RouteErrorBoundary, and the root layout exports RootErrorBoundary for everything else.
import type { ErrorBoundaryProps } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { AppProviders, useTheme } from '@/providers/AppProviders';
import { Button, EmptyState } from '@/ui/primitives';

/** Inside the app's providers, so it is localized and themed, with Try again. */
export function RouteErrorBoundary({ retry }: ErrorBoundaryProps) {
  const t = useTranslations('common');
  const { color } = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: 'center', backgroundColor: color.surfaceCanvas }}>
      <EmptyState
        icon="alert-triangle"
        title={t('states.errorTitle')}
        body={t('states.errorBody')}
        action={<Button label={t('actions.retry')} onPress={() => void retry()} />}
      />
    </View>
  );
}

/**
 * The root layout's boundary replaces the root layout itself, so it brings its own theme and
 * language (not the session providers, which may be what failed).
 */
export function RootErrorBoundary(props: ErrorBoundaryProps) {
  return (
    <SafeAreaProvider>
      <AppProviders>
        <RouteErrorBoundary {...props} />
      </AppProviders>
    </SafeAreaProvider>
  );
}
