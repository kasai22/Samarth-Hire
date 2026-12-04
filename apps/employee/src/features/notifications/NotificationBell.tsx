// App bar bell (S8): opens the notification list; a badge shows how many are unread.
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useUnreadCount } from '@/features/notifications/hooks';
import { useTheme } from '@/providers/AppProviders';
import { Icon, Text } from '@/ui/primitives';

export function NotificationBell({ onNav }: { onNav: boolean }) {
  const t = useTranslations('employee.notifications');
  const { color, size, radius } = useTheme();
  const unread = useUnreadCount();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('open')}, ${t('unreadCount', { count: unread })}`}
      onPress={() => router.push('/notifications')}
      testID="open-notifications"
      style={{
        width: size.touchMin,
        height: size.touchMin,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name="bell" color={onNav ? color.onNav : color.ink} />
      {unread ? (
        <View
          testID="unread-badge"
          style={{
            position: 'absolute',
            top: 6,
            right: 4,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 4,
            borderRadius: radius.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color.brandGold,
          }}
        >
          <Text variant="caption" weight={700} style={{ color: color.onGold, lineHeight: 16 }}>
            {unread > 9 ? '9+' : String(unread)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}
