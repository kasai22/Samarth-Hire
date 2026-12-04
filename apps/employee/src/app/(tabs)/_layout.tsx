// Bottom navigation: Home · Find Jobs · My Applications · My Profile (D-61).
import type { ErrorBoundaryProps } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { NotificationBell } from '@/features/notifications/NotificationBell';
import { useTheme } from '@/providers/AppProviders';
import { AppBar, BottomNav, TAB_ITEMS } from '@/ui/chrome';
import { Button, EmptyState } from '@/ui/primitives';

export default function TabsLayout() {
  const t = useTranslations();
  const { color } = useTheme();
  const title = (route: string) =>
    route === 'index' ? t('common.appName') : t(`employee.tabs.${TAB_ITEMS[route]!.label}`);
  return (
    <Tabs
      tabBar={(props) => <BottomNav {...props} />}
      screenOptions={({ route }) => ({
        header: () => (
          <AppBar
            variant={route.name === 'index' ? 'brand' : 'standard'}
            title={title(route.name)}
            action={<NotificationBell onNav={route.name === 'index'} />}
          />
        ),
        sceneStyle: { backgroundColor: color.surfaceCanvas },
      })}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="jobs" />
      <Tabs.Screen name="applications" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}

/** Any screen that throws lands here (inside providers, so it is localized), with Try again. */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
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
