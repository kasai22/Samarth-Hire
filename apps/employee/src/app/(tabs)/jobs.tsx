// Find Jobs (E-02, brief §6–7): search, filters & sort, paged results, and Saved jobs as a second
// segment (no fifth tab, D-61). Results come from search_jobs (gated server-side, D-65).
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  TextInput,
  View,
} from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { FilterSheet } from '@/features/jobs/FilterSheet';
import {
  filterCount,
  flattenPages,
  useJobSearch,
  useSavedIds,
  useSavedJobs,
  useToggleSaved,
} from '@/features/jobs/hooks';
import { JobCard } from '@/features/jobs/JobCard';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { useLocale, useTheme } from '@/providers/AppProviders';
import { textStyle } from '@/theme/theme';
import { Button, EmptyState, Icon, Text } from '@/ui/primitives';

type Segment = 'all' | 'saved';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

const openJob = (id: string) => router.push({ pathname: '/job/[id]', params: { id } });

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTranslations('employee.jobs');
  const { color, space, radius, size } = useTheme();
  const { locale } = useLocale();
  return (
    <View
      style={{
        minHeight: size.touchMin,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        paddingLeft: space[3],
        borderRadius: radius.pill,
        borderWidth: 1,
        borderColor: color.borderStrong,
        backgroundColor: color.surface,
      }}
    >
      <Icon name="search" size={20} color={color.inkMuted} />
      <TextInput
        accessibilityLabel={t('searchLabel')}
        placeholder={t('searchPlaceholder')}
        placeholderTextColor={color.inkSubtle}
        value={value}
        onChangeText={onChange}
        returnKeyType="search"
        maxLength={100}
        testID="job-search"
        style={[
          textStyle('body', locale),
          { flex: 1, color: color.ink, paddingVertical: space[2] },
        ]}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('clearSearch')}
          onPress={() => onChange('')}
          style={{
            width: size.touchMin,
            height: size.touchMin,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="x" size={20} color={color.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

function Segments({ value, onChange }: { value: Segment; onChange: (s: Segment) => void }) {
  const t = useTranslations('employee.jobs.segments');
  const { color, space, radius } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        padding: 4,
        gap: 4,
        borderRadius: radius.pill,
        backgroundColor: color.surfaceSunken,
      }}
    >
      {(['all', 'saved'] as const).map((s) => {
        const selected = s === value;
        return (
          <Pressable
            key={s}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(s)}
            testID={`segment-${s}`}
            style={{
              flex: 1,
              minHeight: 40,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: space[3],
              borderRadius: radius.pill,
              backgroundColor: selected ? color.surface : 'transparent',
            }}
          >
            <Text variant="label" style={{ color: selected ? color.brandGreen : color.inkMuted }}>
              {t(s)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SavedList() {
  const t = useTranslations('employee.jobs');
  const tc = useTranslations('common');
  const { color, space, radius } = useTheme();
  const message = useErrorMessage();
  const saved = useSavedJobs();
  const toggle = useToggleSaved();
  if (saved.isPending)
    return <ActivityIndicator color={color.brandGreen} style={{ marginTop: space[8] }} />;
  if (saved.error) {
    return (
      <EmptyState
        icon="wifi-off"
        title={tc('states.errorTitle')}
        body={message(saved.error)}
        action={<Button label={tc('actions.retry')} onPress={() => void saved.refetch()} />}
      />
    );
  }
  if (!saved.data.length) {
    return <EmptyState icon="bookmark" title={t('saved.emptyTitle')} body={t('saved.emptyBody')} />;
  }
  return (
    <View style={{ gap: space[3] }}>
      {saved.data.map((j) =>
        j.available ? (
          <JobCard
            key={j.id}
            job={j}
            saved
            onPress={() => openJob(j.id)}
            onToggleSaved={() => toggle.mutate({ job: j, saved: false })}
          />
        ) : (
          <View
            key={j.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[3],
              padding: space[4],
              borderRadius: radius.lg,
              borderWidth: 1,
              borderColor: color.border,
              backgroundColor: color.surfaceSunken,
            }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text variant="label" tone="inkMuted" numberOfLines={1}>
                {j.title ?? '—'}
              </Text>
              <Text variant="bodySm" tone="inkSubtle" numberOfLines={1}>
                {j.company_name}
              </Text>
              <Text variant="caption" tone="inkSubtle">
                {t('saved.unavailable')}
              </Text>
            </View>
            <Button
              variant="ghost"
              icon="trash"
              label={t('saved.remove')}
              accessibilityLabel={`${t('saved.remove')}: ${j.title ?? ''}`}
              onPress={() => toggle.mutate({ job: j, saved: false })}
            />
          </View>
        ),
      )}
    </View>
  );
}

export default function FindJobsScreen() {
  const t = useTranslations('employee.jobs');
  const tc = useTranslations('common');
  const { color, space } = useTheme();
  const message = useErrorMessage();
  const [segment, setSegment] = useState<Segment>('all');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 400);
  const [filters, setFilters] = useState<api.JobFilters>({});
  const [sort, setSort] = useState<api.JobSort>('relevant');
  const [sheetOpen, setSheetOpen] = useState(false);
  const applied = useMemo(() => (q ? { ...filters, q } : filters), [filters, q]);
  const search = useJobSearch(applied, sort);
  const savedIds = useSavedIds();
  const toggle = useToggleSaved();
  const items = flattenPages(search.data);
  const total = search.data?.pages[0]?.total ?? 0;
  const nFilters = filterCount(filters);

  useEffect(() => {
    if (q) api.track('job_search_performed', { has_query: true, query_length: q.length });
  }, [q]);

  const header = (
    <View style={{ gap: space[3], paddingBottom: space[3] }}>
      <SearchBox value={text} onChange={setText} />
      <Segments value={segment} onChange={setSegment} />
      {segment === 'all' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <Text
            variant="bodySm"
            tone="inkMuted"
            style={{ flex: 1 }}
            accessibilityLiveRegion="polite"
          >
            {search.data ? `${t('results', { count: total })} · ${t(`sortOptions.${sort}`)}` : ' '}
          </Text>
          <Button
            variant={nFilters ? 'primary' : 'secondary'}
            icon="filter"
            label={nFilters ? t('filtersCount', { count: nFilters }) : t('filters')}
            onPress={() => setSheetOpen(true)}
            testID="open-filters"
          />
        </View>
      ) : null}
    </View>
  );

  const body =
    segment === 'saved' ? undefined : search.isPending ? (
      <ActivityIndicator
        color={color.brandGreen}
        accessibilityLabel={tc('states.loading')}
        style={{ marginTop: space[8] }}
      />
    ) : search.error ? (
      <EmptyState
        icon="wifi-off"
        title={tc('states.errorTitle')}
        body={message(search.error)}
        action={<Button label={tc('actions.retry')} onPress={() => void search.refetch()} />}
      />
    ) : nFilters || q ? (
      <EmptyState
        icon="search"
        title={t('noResultsTitle')}
        body={t('noResultsBody')}
        action={
          <Button
            variant="secondary"
            label={t('clearFilters')}
            onPress={() => {
              setFilters({});
              setText('');
            }}
          />
        }
      />
    ) : (
      <EmptyState icon="briefcase" title={t('emptyTitle')} body={t('emptyBody')} />
    );

  return (
    <>
      <FlatList
        style={{ flex: 1, backgroundColor: color.surfaceCanvas }}
        contentContainerStyle={{ padding: space[4], gap: space[3], flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        data={segment === 'all' ? items : []}
        keyExtractor={(j) => j.id}
        ListHeaderComponent={header}
        ListEmptyComponent={segment === 'saved' ? <SavedList /> : body}
        renderItem={({ item }) => (
          <JobCard
            job={item}
            saved={savedIds.has(item.id)}
            onPress={() => openJob(item.id)}
            onToggleSaved={() => toggle.mutate({ job: item, saved: !savedIds.has(item.id) })}
          />
        )}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (search.hasNextPage && !search.isFetchingNextPage) void search.fetchNextPage();
        }}
        ListFooterComponent={
          search.isFetchingNextPage ? (
            <ActivityIndicator color={color.brandGreen} accessibilityLabel={t('loadingMore')} />
          ) : undefined
        }
        refreshControl={
          <RefreshControl
            refreshing={search.isRefetching && !search.isFetchingNextPage}
            onRefresh={() => void search.refetch()}
            colors={[color.brandGreen]}
          />
        }
      />
      {sheetOpen ? (
        <FilterSheet
          visible
          filters={filters}
          sort={sort}
          onClose={() => setSheetOpen(false)}
          onApply={(f, s) => {
            setFilters(f);
            setSort(s);
            setSheetOpen(false);
            api.track('job_filter_applied', { filters: filterCount(f), sort: s });
          }}
        />
      ) : null}
    </>
  );
}
