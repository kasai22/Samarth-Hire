// Notification settings (E-16, brief §12, D-75): phone permission plus which kinds of update may
// arrive as a push. The in-app list always keeps every update; job alerts are fully opt-out.
import { router } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { useNotificationPrefs, useUpdatePrefs } from '@/features/notifications/hooks';
import { PushPrompt } from '@/features/notifications/PushPrompt';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { Section, SwitchRow } from '@/ui/forms';
import { Button, EmptyState, Text } from '@/ui/primitives';

const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

const KINDS: { key: keyof api.NotificationPrefs; label: string }[] = [
  { key: 'push_application_updates', label: 'application' },
  { key: 'push_job_alerts', label: 'jobAlerts' },
  { key: 'push_rewards', label: 'rewards' },
  { key: 'push_account', label: 'account' },
];

export default function NotificationSettingsScreen() {
  const t = useTranslations('employee.notifications');
  const tc = useTranslations('common');
  const { color, space } = useTheme();
  const message = useErrorMessage();
  const prefs = useNotificationPrefs();
  const update = useUpdatePrefs();

  return (
    <FormScreen title={t('settingsTitle')} onBack={back}>
      <Section title={t('pushTitle')}>
        <PushPrompt />
      </Section>
      {prefs.isPending ? (
        <ActivityIndicator
          size="large"
          color={color.brandGreen}
          accessibilityLabel={tc('states.loading')}
        />
      ) : prefs.error ? (
        <EmptyState
          icon="wifi-off"
          title={tc('states.errorTitle')}
          body={message(prefs.error)}
          action={<Button label={tc('actions.retry')} onPress={() => void prefs.refetch()} />}
        />
      ) : (
        <Section title={t('title')}>
          <View style={{ gap: space[1] }}>
            {KINDS.map(({ key, label }) => (
              <SwitchRow
                key={key}
                label={t(`kinds.${label}.label`)}
                help={t(`kinds.${label}.help`)}
                value={prefs.data[key]}
                onChange={(next) => update.mutate({ [key]: next })}
                testID={`pref-${key}`}
              />
            ))}
          </View>
          {update.error ? (
            <Text variant="bodySm" tone="danger" accessibilityLiveRegion="polite">
              {message(update.error)}
            </Text>
          ) : null}
          <Text variant="caption" tone="inkMuted">
            {t('kindsHelp')}
          </Text>
        </Section>
      )}
    </FormScreen>
  );
}
