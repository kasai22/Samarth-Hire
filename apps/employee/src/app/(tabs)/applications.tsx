// My Applications (E-09, EMP-014/015): Active and Closed lists with the employer's current status.
// Statuses are read-only here: only the employer (or an admin) changes them.
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { timestampToDisplayDate } from '@/lib/format';
import { isClosedApplication, useApplications } from '@/features/applications/hooks';
import { StatusBadge } from '@/features/applications/StatusBadge';
import { openApplication } from '@/features/jobs/JobCard';
import { useErrorMessage, useLabel, useReferenceData } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { Button, EmptyState, Icon, Segments, Text } from '@/ui/primitives';

type Segment = 'active' | 'closed';

function ApplicationRow({ a }: { a: api.ApplicationSummary }) {
  const t = useTranslations('employee.applications');
  const tc = useTranslations('employee.jobs.card');
  const { color, space, radius } = useTheme();
  const label = useLabel();
  const reference = useReferenceData().data;
  const area = reference?.localities.find((l) => l.id === a.locality_id);
  const applied = t('appliedOn', { date: timestampToDisplayDate(a.applied_at) });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[a.job_title, a.company_name, t(`status.${a.status}`), applied]
        .filter(Boolean)
        .join(', ')}
      onPress={() => openApplication(a.id)}
      testID={`application-${a.job_id}`}
      style={({ pressed }) => ({
        padding: space[4],
        gap: space[2],
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: color.border,
        backgroundColor: pressed ? color.surfaceSunken : color.surface,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[2] }}>
        <Text variant="h3" numberOfLines={2} style={{ flex: 1 }}>
          {a.job_title}
        </Text>
        <Icon name="chevron-right" color={color.inkSubtle} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
        <Text variant="bodySm" tone="inkMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
          {[a.company_name, area ? label(area) : null].filter(Boolean).join(' · ')}
        </Text>
        {a.company_verified ? (
          <View accessibilityLabel={tc('verified')} accessible>
            <Icon name="shield-check" size={16} color={color.brandGreen} />
          </View>
        ) : null}
      </View>
      <StatusBadge status={a.status} />
      <Text variant="caption" tone="inkSubtle">
        {a.job_open ? applied : `${applied} · ${tc('closed')}`}
      </Text>
    </Pressable>
  );
}

export default function MyApplicationsScreen() {
  const t = useTranslations('employee.applications');
  const tc = useTranslations('common');
  const { color, space } = useTheme();
  const message = useErrorMessage();
  const list = useApplications();
  const [segment, setSegment] = useState<Segment>('active');
  const all = list.data ?? [];
  const shown = all.filter((a) => isClosedApplication(a) === (segment === 'closed'));
  const browse = <Button label={t('browseJobs')} onPress={() => router.navigate('/jobs')} />;

  const empty = list.isPending ? (
    <ActivityIndicator
      color={color.brandGreen}
      accessibilityLabel={tc('states.loading')}
      style={{ marginTop: space[8] }}
    />
  ) : list.error ? (
    <EmptyState
      icon="wifi-off"
      title={tc('states.errorTitle')}
      body={message(list.error)}
      action={<Button label={tc('actions.retry')} onPress={() => void list.refetch()} />}
    />
  ) : !all.length ? (
    <EmptyState icon="briefcase" title={t('emptyTitle')} body={t('emptyBody')} action={browse} />
  ) : segment === 'active' ? (
    <EmptyState
      icon="briefcase"
      title={t('activeEmptyTitle')}
      body={t('activeEmptyBody')}
      action={browse}
    />
  ) : (
    <EmptyState icon="briefcase" title={t('closedEmptyTitle')} body={t('closedEmptyBody')} />
  );

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: color.surfaceCanvas }}
      contentContainerStyle={{ padding: space[4], gap: space[3], flexGrow: 1 }}
      data={shown}
      keyExtractor={(a) => a.id}
      ListHeaderComponent={
        all.length ? (
          <View style={{ paddingBottom: space[3] }}>
            <Segments
              value={segment}
              onChange={setSegment}
              options={(['active', 'closed'] as const).map((v) => ({
                value: v,
                label: t(`segments.${v}`, {
                  count: all.filter((a) => isClosedApplication(a) === (v === 'closed')).length,
                }),
              }))}
            />
          </View>
        ) : undefined
      }
      ListEmptyComponent={empty}
      renderItem={({ item }) => <ApplicationRow a={item} />}
      refreshControl={
        <RefreshControl
          refreshing={list.isRefetching}
          onRefresh={() => void list.refetch()}
          colors={[color.brandGreen]}
        />
      }
    />
  );
}
