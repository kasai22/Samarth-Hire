// Asks for notification permission in context (after applying, in the inbox), never at launch.
// Shows nothing once notifications are on; points to phone settings once Android stops asking.
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useEnablePush, usePushPermission } from '@/features/notifications/hooks';
import { openPushSettings } from '@/lib/push';
import { useTheme } from '@/providers/AppProviders';
import { Banner, Button } from '@/ui/primitives';

export function PushPrompt({ compact }: { compact?: boolean }) {
  const t = useTranslations('employee.notifications');
  const { space } = useTheme();
  const permission = usePushPermission();
  const enable = useEnablePush();
  const state = enable.data ?? permission.data;
  if (!state || state === 'granted') return null;
  if (state === 'unavailable') {
    return compact ? null : <Banner tone="info" icon="bell" title={t('pushUnavailable')} />;
  }
  return (
    <View style={{ gap: space[2] }} testID="push-prompt">
      <Banner
        tone="info"
        icon="bell"
        title={state === 'denied' ? t('pushOff') : t('permissionTitle')}
        body={state === 'denied' ? undefined : t('permissionBody')}
      />
      {state === 'denied' ? (
        <Button
          variant="secondary"
          label={t('pushSettingsAction')}
          onPress={openPushSettings}
          testID="push-open-settings"
        />
      ) : (
        <Button
          variant="secondary"
          icon="bell"
          label={t('permissionAllow')}
          loading={enable.isPending}
          onPress={() => enable.mutate()}
          testID="push-allow"
        />
      )}
    </View>
  );
}
