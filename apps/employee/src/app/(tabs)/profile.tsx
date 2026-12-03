// My Profile: language choice, sign-in state and build information. OTP sign-in and the
// candidate profile form arrive with slice S1.
import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { publicConfig } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/providers/AppProviders';
import { Screen } from '@/ui/chrome';
import { Banner, EmptyState, LanguageSwitch, Text } from '@/ui/primitives';

function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_event, session) =>
      setSignedIn(Boolean(session)),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  return signedIn;
}

export default function MyProfileScreen() {
  const t = useTranslations();
  const { color, space, radius } = useTheme();
  const signedIn = useSignedIn();
  return (
    <Screen>
      {!publicConfig.configured ? (
        <Banner tone="warning" icon="alert-triangle" title={t('shell.configRequired')} />
      ) : null}

      {signedIn ? (
        <Text variant="h3">{t('employee.profile.signedIn')}</Text>
      ) : (
        <EmptyState
          icon="user"
          title={t('employee.profile.guestTitle')}
          body={t('employee.profile.guestBody')}
        />
      )}

      <View
        style={{
          gap: space[3],
          padding: space[4],
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: color.border,
          backgroundColor: color.surface,
        }}
      >
        <Text variant="label" accessibilityRole="header">
          {t('employee.profile.language')}
        </Text>
        <LanguageSwitch />
      </View>

      <Text variant="caption" tone="inkSubtle" style={{ textAlign: 'center' }}>
        {t('employee.profile.version', {
          version: Constants.expoConfig?.version ?? '—',
          environment: publicConfig.appEnv,
        })}
      </Text>
    </Screen>
  );
}
