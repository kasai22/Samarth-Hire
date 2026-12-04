// Notifications (E-12, brief §12, D-75): every update stored in Supabase, newest first, grouped Today /
// Earlier. Unread entries are marked; tapping one opens what it is about and marks it read.
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useTranslations } from 'use-intl';

import type { IconName } from '@samarth/design-tokens/icons';

import type * as api from '@/lib/api';
import { formatRupees, timestampToDisplayDate } from '@/lib/format';
import { useErrorMessage } from '@/features/onboarding/hooks';
import {
  groupByDay,
  useMarkRead,
  useNotifications,
  useOpenNotification,
} from '@/features/notifications/hooks';
import { PushPrompt } from '@/features/notifications/PushPrompt';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { Button, EmptyState, Icon, ListRow, Text } from '@/ui/primitives';

const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

function iconFor(type: api.NotificationType): IconName {
  if (type === 'job_alert') return 'briefcase';
  if (type.startsWith('application_'))
    return type === 'application_interview_scheduled' ? 'calendar' : 'file';
  return type.startsWith('payout_') ? 'rupee' : 'star';
}

function time(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : timestampToDisplayDate(iso);
}

function Item({ n }: { n: api.AppNotification }) {
  const t = useTranslations('notifications');
  const tn = useTranslations('employee.notifications');
  const { color, space, radius } = useTheme();
  const open = useOpenNotification();
  const values = {
    job: n.params.job ?? '',
    amount: formatRupees(n.params.amount ?? 0),
    count: n.params.count ?? 0,
  };
  const title = t(`${n.type}.title`, values);
  const body = t(`${n.type}.body`, values);
  const unread = !n.read_at;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${unread ? `${tn('unread')}, ` : ''}${title}. ${body}. ${time(n.created_at)}`}
      onPress={() => open(n)}
      testID={`notification-${n.id}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space[3],
        padding: space[4],
        backgroundColor: pressed ? color.surfaceSunken : unread ? color.green050 : color.surface,
        borderRadius: radius.md,
      })}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: radius.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.green100,
        }}
      >
        <Icon name={iconFor(n.type)} size={20} color={color.brandGreen} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" weight={unread ? 700 : 500}>
          {title}
        </Text>
        <Text variant="bodySm" tone="inkMuted">
          {body}
        </Text>
        <Text variant="caption" tone="inkSubtle">
          {time(n.created_at)}
        </Text>
      </View>
      {unread ? (
        <View
          style={{
            width: 10,
            height: 10,
            marginTop: space[2],
            borderRadius: radius.pill,
            backgroundColor: color.brandGold,
          }}
        />
      ) : null}
    </Pressable>
  );
}

function Group({ title, list }: { title: string; list: api.AppNotification[] }) {
  const { space } = useTheme();
  if (!list.length) return null;
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="label" tone="inkMuted" accessibilityRole="header">
        {title}
      </Text>
      {list.map((n) => (
        <Item key={n.id} n={n} />
      ))}
    </View>
  );
}

export default function NotificationsScreen() {
  const t = useTranslations('employee.notifications');
  const tc = useTranslations('common');
  const { color, space } = useTheme();
  const message = useErrorMessage();
  const q = useNotifications();
  const mark = useMarkRead();
  const unread = q.data?.filter((n) => !n.read_at).length ?? 0;
  const groups = groupByDay(q.data ?? []);

  return (
    <FormScreen title={t('title')} onBack={back}>
      <PushPrompt />
      {q.isPending ? (
        <ActivityIndicator
          size="large"
          color={color.brandGreen}
          accessibilityLabel={tc('states.loading')}
        />
      ) : q.error ? (
        <EmptyState
          icon="wifi-off"
          title={tc('states.errorTitle')}
          body={message(q.error)}
          action={<Button label={tc('actions.retry')} onPress={() => void q.refetch()} />}
        />
      ) : q.data.length ? (
        <View style={{ gap: space[5] }}>
          <Text
            variant="bodySm"
            tone="inkMuted"
            accessibilityLiveRegion="polite"
            testID="unread-summary"
          >
            {t('unreadCount', { count: unread })}
          </Text>
          {unread ? (
            <Button
              variant="ghost"
              icon="check"
              label={t('markAllRead')}
              onPress={() => mark.mutate(undefined)}
              testID="mark-all-read"
            />
          ) : null}
          <Group title={t('today')} list={groups.today} />
          <Group title={t('earlier')} list={groups.earlier} />
        </View>
      ) : (
        <EmptyState icon="bell" title={t('emptyTitle')} body={t('emptyBody')} />
      )}
      <ListRow
        icon="settings"
        label={t('settings')}
        onPress={() => router.push('/notification-settings')}
        testID="open-notification-settings"
      />
    </FormScreen>
  );
}
