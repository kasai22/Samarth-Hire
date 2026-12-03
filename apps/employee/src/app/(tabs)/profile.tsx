// My Profile (signed in and complete — the gate guarantees it): who is signed in, language, sign out.
// Section editors, CV management, privacy and help arrive with slice S2.
import Constants from 'expo-constants';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { formatPhone } from '@/lib/format';
import { publicConfig } from '@/lib/env';
import { useSession } from '@/lib/session';
import { useProfile } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { Screen } from '@/ui/chrome';
import { Button, LanguageSwitch, Text } from '@/ui/primitives';

export default function MyProfileScreen() {
  const t = useTranslations();
  const { color, space, radius } = useTheme();
  const { signOut } = useSession();
  const profile = useProfile();
  const card = {
    gap: space[3],
    padding: space[4],
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.surface,
  } as const;
  return (
    <Screen>
      <View style={card}>
        <Text variant="h2" accessibilityRole="header">
          {profile.data?.full_name ?? ' '}
        </Text>
        {profile.data ? (
          <Text variant="body" tone="inkMuted">
            {formatPhone(profile.data.mobile_e164)}
          </Text>
        ) : null}
      </View>

      <View style={card}>
        <Text variant="label" accessibilityRole="header">
          {t('employee.profile.language')}
        </Text>
        <LanguageSwitch />
      </View>

      <Button
        variant="danger"
        icon="logout"
        label={t('common.actions.signOut')}
        onPress={() => void signOut()}
        testID="sign-out"
      />

      <Text variant="caption" tone="inkSubtle" style={{ textAlign: 'center' }}>
        {t('employee.profile.version', {
          version: Constants.expoConfig?.version ?? '—',
          environment: publicConfig.appEnv,
        })}
      </Text>
    </Screen>
  );
}
