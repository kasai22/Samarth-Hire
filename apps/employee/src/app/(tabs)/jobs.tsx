// Find Jobs (E-02, brief §6–7): search, filters & sort, paged results, and Saved jobs as a second
// segment (no fifth tab, D-61). Results come from search_jobs (gated server-side, D-65).
import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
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
import { AppliedStatus, JobCard } from '@/features/jobs/JobCard';
import { useAppliedJobs } from '@/features/applications/hooks';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { SearchBox } from '@/features/jobs/SearchBox';
import { useTheme } from '@/providers/AppProviders';
import { Button, EmptyState, Segments, Text } from '@/ui/primitives';

type Segment = 'all' | 'saved';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

function SavedList() {
  const t = useTranslations('employee.jobs');
  const tc = useTranslations('common');
  const { color, space, radius } = useTheme();
  const message = useErrorMessage();
  const saved = useSavedJobs();
  const toggle = useToggleSaved();
  const applied = useAppliedJobs();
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
            onToggleSaved={() => toggle.mutate({ job: j, saved: false })}
          />
        ) : (
          <View
            key={j.id}
            style={{
              gap: space[3],
              padding: space[4],
              borderRadius: radius.lg,
              borderWidth: 1,
              borderColor: color.border,
              backgroundColor: color.surfaceSunken,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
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
            {applied.get(j.id) ? (
              <AppliedStatus application={applied.get(j.id)!} />
            ) : (
              <Button
                label={t('card.closed')}
                icon="lock"
                disabled
                onPress={() => undefined}
                testID={`closed-${j.id}`}
              />
            )}
          </View>
        ),
      )}
    </View>
  );
}

/**
 * What Home hands over (search text, a category, areas, a sort, or the Saved segment). `at` makes
 * every hand-off distinct, so tapping the same shortcut twice applies it again.
 */
export type JobsHandoff = {
  q?: string;
  category?: string;
  area?: string;
  sort?: api.JobSort;
  segment?: Segment;
  at?: string;
};

export default function FindJobsScreen() {
  const t = useTranslations('employee.jobs');
  const tc = useTranslations('common');
  const { color, space } = useTheme();
  const message = useErrorMessage();
  const params = useLocalSearchParams<JobsHandoff>();
  const [segment, setSegment] = useState<Segment>('all');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 400);
  const [filters, setFilters] = useState<api.JobFilters>({});
  const [sort, setSort] = useState<api.JobSort>('relevant');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [handoff, setHandoff] = useState<string | undefined>();
  if (params.at && params.at !== handoff) {
    setHandoff(params.at);
    setSegment(params.segment === 'saved' ? 'saved' : 'all');
    setText(params.q ?? '');
    setFilters({
      ...(params.category ? { category_ids: params.category.split(',') } : {}),
      ...(params.area ? { locality_ids: params.area.split(',') } : {}),
    });
    setSort(params.sort ?? 'relevant');
  }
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
      <Segments
        value={segment}
        onChange={setSegment}
        options={(['all', 'saved'] as const).map((v) => ({ value: v, label: t(`segments.${v}`) }))}
      />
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
