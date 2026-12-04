// Home dashboard (E-02 home, brief §5, D-73): greeting with name and area, search, profile strength,
// saved-jobs shortcut, then job sections from home_feed — recommended (with the reasons), featured,
// near you, popular categories, recently posted — and the Samarth Rewards banner. Every section has
// loading, empty, success and error states; all jobs come from Supabase.
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { formatRupees } from '@/lib/format';
import { browseJobs, firstName, greetingKey, useHomeFeed } from '@/features/home/hooks';
import { useSavedIds, useSavedJobs, useToggleSaved } from '@/features/jobs/hooks';
import { JobCard } from '@/features/jobs/JobCard';
import { SearchBox } from '@/features/jobs/SearchBox';
import {
  useErrorMessage,
  useLabel,
  useProfile,
  useReferenceData,
} from '@/features/onboarding/hooks';
import { openSection, profileStrength } from '@/features/profile/strength';
import { useShareReferral } from '@/features/rewards/hooks';
import { useTheme } from '@/providers/AppProviders';
import { ProgressBar } from '@/ui/forms';
import { Button, Icon, Text } from '@/ui/primitives';

type SectionState = 'loading' | 'error' | 'ready';

function HomeSection({
  title,
  state,
  empty,
  emptyText,
  onSeeAll,
  onRetry,
  testID,
  children,
}: {
  title: string;
  state: SectionState;
  empty: boolean;
  emptyText: string;
  onSeeAll?: () => void;
  onRetry: () => void;
  testID: string;
  children: ReactNode;
}) {
  const t = useTranslations('employee.home');
  const tc = useTranslations('common');
  const { color, space, radius } = useTheme();
  const message = (
    <View
      style={{
        padding: space[4],
        gap: space[3],
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: color.border,
        backgroundColor: color.surface,
      }}
    >
      {state === 'loading' ? (
        <ActivityIndicator color={color.brandGreen} accessibilityLabel={tc('states.loading')} />
      ) : state === 'error' ? (
        <>
          <Text variant="bodySm" tone="inkMuted">
            {t('sectionError')}
          </Text>
          <Button variant="secondary" label={tc('actions.retry')} onPress={onRetry} />
        </>
      ) : (
        <Text variant="bodySm" tone="inkMuted">
          {emptyText}
        </Text>
      )}
    </View>
  );
  return (
    <View style={{ gap: space[3] }} testID={testID}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space[4] }}>
        <Text variant="h3" accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </Text>
        {onSeeAll && state === 'ready' && !empty ? (
          <Button variant="ghost" label={t('seeAll')} onPress={onSeeAll} />
        ) : null}
      </View>
      {state === 'ready' && !empty ? (
        children
      ) : (
        <View style={{ paddingHorizontal: space[4] }}>{message}</View>
      )}
    </View>
  );
}

/** A horizontal row of job cards (DS JobCard), each one Apply-first. */
function JobRow({
  jobs,
  reasons,
}: {
  jobs: (api.JobCard & { reasons?: api.MatchReason[] })[];
  reasons?: boolean;
}) {
  const { space } = useTheme();
  const { width } = useWindowDimensions();
  const savedIds = useSavedIds();
  const toggle = useToggleSaved();
  const cardWidth = Math.min(width * 0.86, 360);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: space[4], gap: space[3] }}
    >
      {jobs.map((j) => (
        <View key={j.id} style={{ width: cardWidth }}>
          <JobCard
            job={j}
            saved={savedIds.has(j.id)}
            onToggleSaved={() => toggle.mutate({ job: j, saved: !savedIds.has(j.id) })}
            reasons={reasons ? j.reasons : undefined}
          />
        </View>
      ))}
    </ScrollView>
  );
}

function Tile({
  icon,
  label,
  value,
  onPress,
  testID,
}: {
  icon: 'bookmark' | 'briefcase';
  label: string;
  value: string;
  onPress: () => void;
  testID: string;
}) {
  const { color, space, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 72,
        padding: space[3],
        gap: space[1],
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: color.border,
        backgroundColor: pressed ? color.surfaceSunken : color.surface,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Icon name={icon} size={20} color={color.brandGreen} />
        <Text variant="h3">{value}</Text>
      </View>
      <Text variant="bodySm" tone="inkMuted">
        {label}
      </Text>
    </Pressable>
  );
}

function RewardsBanner({ rewards }: { rewards: api.HomeFeed['rewards'] | undefined }) {
  const t = useTranslations('employee.home.rewards');
  const { color, space, radius } = useTheme();
  const per = rewards?.amount_per_referral ?? 20;
  const block = rewards?.block_size ?? 5;
  const share = useShareReferral();
  return (
    <View
      testID="rewards-banner"
      style={{
        marginHorizontal: space[4],
        padding: space[4],
        gap: space[3],
        borderRadius: radius.lg,
        backgroundColor: color.brandGreen,
      }}
    >
      <Text variant="caption" weight={700} tone="onBrand">
        {t('eyebrow')}
      </Text>
      <Text variant="h2" tone="onBrand" accessibilityRole="header">
        {t('title', { count: block, amount: formatRupees(per * block) })}
      </Text>
      <Text variant="bodySm" tone="onBrand">
        {t('body', { amount: formatRupees(per) })}
      </Text>
      {rewards?.code ? (
        <Text variant="label" tone="onBrand">
          {t('yourCode', { code: rewards.code })}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        <Button
          variant="secondary"
          icon="send"
          label={t('invite')}
          onPress={() => void share(rewards?.code, 'whatsapp')}
          testID="home-invite"
        />
        <Button
          variant="secondary"
          icon="star"
          label={t('viewRewards')}
          onPress={() => router.push('/rewards')}
          testID="open-rewards"
        />
      </View>
      <Text variant="caption" tone="onBrand">
        {t('terms')}
      </Text>
    </View>
  );
}

export default function HomeScreen() {
  const t = useTranslations('employee.home');
  const tp = useTranslations('employee.profile');
  const { color, space, radius } = useTheme();
  const label = useLabel();
  const message = useErrorMessage();
  const reference = useReferenceData().data;
  const profile = useProfile();
  const feed = useHomeFeed();
  const saved = useSavedJobs();
  const [text, setText] = useState('');

  const state: SectionState = feed.isPending ? 'loading' : feed.error ? 'error' : 'ready';
  const retry = () => void feed.refetch();
  const p = profile.data;
  const name = firstName(p?.full_name);
  const area = reference?.localities.find((l) => l.id === p?.locality_id);
  const where = [area ? label(area) : null, reference?.city ? label(reference.city) : null]
    .filter(Boolean)
    .join(', ');
  const strength = p ? profileStrength(p) : null;
  const myAreas = [p?.locality_id, ...(p?.preferred_locality_ids ?? [])].filter(
    (x): x is string => !!x,
  );
  const data = feed.data;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: color.surfaceCanvas }}
      contentContainerStyle={{ paddingVertical: space[4], gap: space[6] }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={feed.isRefetching}
          onRefresh={() => {
            void feed.refetch();
            void profile.refetch();
            void saved.refetch();
          }}
          colors={[color.brandGreen]}
        />
      }
    >
      <View style={{ paddingHorizontal: space[4], gap: space[3] }}>
        <View style={{ gap: space[1] }}>
          <Text variant="h1" accessibilityRole="header">
            {name
              ? t('greeting', { part: greetingKey(), name })
              : t('greetingNoName', { part: greetingKey() })}
          </Text>
          {where ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
              <Icon name="map-pin" size={16} color={color.inkMuted} />
              <Text variant="bodySm" tone="inkMuted" testID="home-location">
                {where}
              </Text>
            </View>
          ) : null}
        </View>
        <SearchBox
          value={text}
          onChange={setText}
          onSubmit={() => browseJobs({ q: text.trim() })}
          testID="home-search"
        />
        {feed.error ? (
          <Text variant="bodySm" tone="danger" accessibilityLiveRegion="polite">
            {message(feed.error)}
          </Text>
        ) : null}
      </View>

      {strength ? (
        <View
          style={{
            marginHorizontal: space[4],
            padding: space[4],
            gap: space[3],
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: color.border,
            backgroundColor: color.surface,
          }}
          testID="home-strength"
        >
          <ProgressBar value={strength.value} label={tp('strength')} />
          {strength.next ? (
            <Button
              variant="secondary"
              icon="plus"
              label={tp(`tips.${strength.next.key}`)}
              onPress={() => openSection(strength.next!.target)}
              testID="home-strength-next"
            />
          ) : (
            <Text variant="bodySm" tone="inkMuted">
              {tp('strengthDone')}
            </Text>
          )}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: space[3], paddingHorizontal: space[4] }}>
        <Tile
          icon="bookmark"
          label={t('savedJobs')}
          value={saved.data ? String(saved.data.length) : '–'}
          onPress={() => browseJobs({ segment: 'saved' })}
          testID="home-saved"
        />
        <Tile
          icon="briefcase"
          label={t('allJobs')}
          value={data ? String(data.total_jobs) : '–'}
          onPress={() => browseJobs({})}
          testID="home-all-jobs"
        />
      </View>

      <HomeSection
        title={t('recommended')}
        state={state}
        empty={!data?.recommended.length}
        emptyText={t('recommendedEmpty')}
        onRetry={retry}
        onSeeAll={() =>
          p?.preferred_category_ids.length
            ? browseJobs({ category: p.preferred_category_ids.join(',') })
            : browseJobs({})
        }
        testID="home-recommended"
      >
        <JobRow jobs={data?.recommended ?? []} reasons />
      </HomeSection>

      <HomeSection
        title={t('featured')}
        state={state}
        empty={!data?.featured.length}
        emptyText={t('featuredEmpty')}
        onRetry={retry}
        testID="home-featured"
      >
        <JobRow jobs={data?.featured ?? []} />
      </HomeSection>

      <HomeSection
        title={t('near')}
        state={state}
        empty={!data?.near.length}
        emptyText={t('nearEmpty')}
        onRetry={retry}
        onSeeAll={() => browseJobs({ area: myAreas.join(',') })}
        testID="home-near"
      >
        <JobRow jobs={data?.near ?? []} />
      </HomeSection>

      <HomeSection
        title={t('categories')}
        state={state}
        empty={!data?.categories.length}
        emptyText={t('categoriesEmpty')}
        onRetry={retry}
        testID="home-categories"
      >
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: space[2],
            paddingHorizontal: space[4],
          }}
        >
          {(data?.categories ?? []).map((c) => {
            const cat = reference?.categories.find((x) => x.id === c.id);
            if (!cat) return null;
            const name = label(cat);
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityLabel={t('categoryA11y', { name, count: c.jobs })}
                onPress={() => browseJobs({ category: c.id })}
                testID={`category-${c.id}`}
                style={({ pressed }) => ({
                  minHeight: 44,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space[2],
                  paddingHorizontal: space[3],
                  borderRadius: radius.pill,
                  borderWidth: 1,
                  borderColor: color.border,
                  backgroundColor: pressed ? color.green050 : color.surface,
                })}
              >
                <Text variant="label">{name}</Text>
                <Text variant="caption" tone="inkMuted">
                  {c.jobs}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </HomeSection>

      <HomeSection
        title={t('recent')}
        state={state}
        empty={!data?.recent.length}
        emptyText={t('recentEmpty')}
        onRetry={retry}
        onSeeAll={() => browseJobs({ sort: 'newest' })}
        testID="home-recent"
      >
        <JobRow jobs={data?.recent ?? []} />
      </HomeSection>

      <RewardsBanner rewards={data?.rewards} />
    </ScrollView>
  );
}
