// Screen 2 — Welcome: brand, one promise, one action.
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { track } from '@/lib/api';
import { publicConfig } from '@/lib/env';
import { useTheme } from '@/providers/AppProviders';
import { BrandLockup } from '@/ui/chrome';
import { Banner, Button, Text } from '@/ui/primitives';

export default function WelcomeScreen() {
  const t = useTranslations();
  const { color, space } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: color.surfaceCanvas,
        paddingTop: insets.top + space[8],
        paddingBottom: insets.bottom + space[6],
        paddingHorizontal: space[6],
        justifyContent: 'space-between',
      }}
    >
      <StatusBar style="dark" />
      <View style={{ alignItems: 'center', gap: space[8] }}>
        <BrandLockup width={260} />
        <View style={{ gap: space[3] }}>
          <Text variant="display" accessibilityRole="header" style={{ textAlign: 'center' }}>
            {t('welcome.title')}
          </Text>
          <Text variant="bodyLg" tone="inkMuted" style={{ textAlign: 'center' }}>
            {t('welcome.body')}
          </Text>
        </View>
      </View>
      <View style={{ gap: space[3] }}>
        {!publicConfig.configured ? (
          <Banner tone="warning" icon="alert-triangle" title={t('shell.configRequired')} />
        ) : null}
        <Button
          label={t('welcome.getStarted')}
          icon="chevron-right"
          onPress={() => {
            track('onboarding_started');
            router.push('/language');
          }}
        />
      </View>
    </View>
  );
}
