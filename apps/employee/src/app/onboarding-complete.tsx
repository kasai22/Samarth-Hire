// Screen 15 — Onboarding completed: a short celebration, then into the marketplace.
import { router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { useTheme } from '@/providers/AppProviders';
import { Button, Icon, Text } from '@/ui/primitives';

export default function OnboardingComplete() {
  const t = useTranslations('onboarding.done');
  const { color, space } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: color.surfaceCanvas,
        paddingTop: insets.top + space[10],
        paddingBottom: insets.bottom + space[6],
        paddingHorizontal: space[6],
        justifyContent: 'space-between',
      }}
    >
      <StatusBar style="dark" />
      <View style={{ alignItems: 'center', gap: space[4] }}>
        <View
          style={{
            width: 96,
            height: 96,
            borderRadius: 48,
            backgroundColor: color.successBg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="check" size={48} color={color.success} />
        </View>
        <Text variant="display" accessibilityRole="header" style={{ textAlign: 'center' }}>
          {t('title')}
        </Text>
        <Text variant="bodyLg" tone="inkMuted" style={{ textAlign: 'center' }}>
          {t('body')}
        </Text>
      </View>
      <Button
        label={t('cta')}
        icon="search"
        testID="start-browsing"
        onPress={() => router.replace('/')}
      />
    </View>
  );
}
