// DS JobCard (Android), used on Find Jobs, Saved jobs and Home. Action hierarchy (Samarth is a job
// application platform, so applying leads):
//   1. Apply Now      — full-width primary button; opens the apply confirm sheet (E-08).
//                       Replaced by "Applied · date" once applied, or a disabled "Job closed".
//   2. View job details — secondary (outlined) button; tapping the card body does the same.
//   3. Save job       — bookmark icon, top-right, its own 48dp target.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { timestampToDisplayDate } from '@/lib/format';
import { ApplySheet } from '@/features/applications/ApplySheet';
import { useApplyState, type ApplyState } from '@/features/applications/hooks';
import { useLabel, useReferenceData } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { Button, Icon, Text } from '@/ui/primitives';
import { useJobText } from './hooks';

export const openJob = (id: string) => router.push({ pathname: '/job/[id]', params: { id } });
export const openApplication = (id: string) =>
  router.push({ pathname: '/application/[id]', params: { id } });

function Tag({ label, tone = 'neutral' }: { label: string; tone?: 'neutral' | 'gold' }) {
  const { color, space, radius } = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: space[2],
        paddingVertical: 2,
        borderRadius: radius.sm,
        backgroundColor: tone === 'gold' ? color.gold100 : color.surfaceSunken,
      }}
    >
      <Text variant="caption" weight={600}>
        {label}
      </Text>
    </View>
  );
}

/** "✓ Applied · 4 Dec 2026": the applied state, in place of Apply. Opens the application. */
export function AppliedStatus({
  application,
  testID,
}: {
  application: api.ApplicationSummary;
  testID?: string;
}) {
  const t = useTranslations('employee.jobs.card');
  const { color, space, radius, size } = useTheme();
  const date = timestampToDisplayDate(application.applied_at);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('appliedA11y', { title: application.job_title, date })}
      onPress={() => openApplication(application.id)}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: size.controlLg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[2],
        paddingHorizontal: space[4],
        borderRadius: radius.md,
        backgroundColor: pressed ? color.green050 : color.successBg,
      })}
    >
      <Icon name="check" size={20} color={color.success} />
      <Text variant="button" style={{ color: color.success }}>
        {t('appliedOn', { date })}
      </Text>
    </Pressable>
  );
}

/** The primary action for a job in a given state: Apply Now, Applied, or Job closed. */
export function ApplyAction({
  job,
  state,
  onApply,
}: {
  job: Pick<api.JobCard, 'id' | 'title'>;
  state: ApplyState;
  onApply: () => void;
}) {
  const t = useTranslations('employee.jobs.card');
  if (state.kind === 'applied') {
    return <AppliedStatus application={state.application} testID={`applied-${job.id}`} />;
  }
  if (state.kind === 'closed') {
    return (
      <Button
        label={t('closed')}
        icon="lock"
        disabled
        onPress={() => undefined}
        testID={`closed-${job.id}`}
      />
    );
  }
  return (
    <Button
      label={t('apply')}
      accessibilityLabel={t('applyA11y', { title: job.title })}
      onPress={onApply}
      testID={`apply-${job.id}`}
    />
  );
}

export function JobCard({
  job,
  saved,
  onToggleSaved,
  reasons,
}: {
  job: api.JobCard;
  saved: boolean;
  onToggleSaved: () => void;
  /** Why Home recommends this job (D-73), shown so the ranking is never a black box. */
  reasons?: api.MatchReason[];
}) {
  const t = useTranslations('employee.jobs.card');
  const tr = useTranslations('employee.home.reasons');
  const { color, space, radius, size } = useTheme();
  const label = useLabel();
  const reference = useReferenceData().data;
  const { salary, posted } = useJobText();
  const applyState = useApplyState()(job);
  const [applying, setApplying] = useState(false);
  const area = reference?.localities.find((l) => l.id === job.locality_id);
  const category = reference?.categories.find((c) => c.id === job.category_id);
  const option = (kind: 'employment_type' | 'shift', code: string | null) => {
    const o = code ? reference?.options[kind].find((x) => x.code === code) : undefined;
    return o ? label(o) : null;
  };
  const tags = [
    option('employment_type', job.employment_type_code),
    ...job.shift_codes.slice(0, 2).map((s) => option('shift', s)),
  ].filter((x): x is string => !!x);
  const where = [area ? label(area) : null, category ? label(category) : null]
    .filter(Boolean)
    .join(' · ');
  const pay = salary(job);

  return (
    <View
      style={{
        borderRadius: radius.lg,
        borderWidth: job.is_featured ? 2 : 1,
        borderColor: job.is_featured ? color.brandGold : color.border,
        backgroundColor: color.surface,
        overflow: 'hidden',
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[job.title, job.company_name, where, pay, posted(job.published_at)]
          .filter(Boolean)
          .join(', ')}
        accessibilityHint={t('viewDetails')}
        onPress={() => openJob(job.id)}
        testID={`job-${job.id}`}
        style={({ pressed }) => ({
          padding: space[4],
          paddingBottom: space[3],
          paddingRight: size.touchMin + space[2],
          gap: space[2],
          backgroundColor: pressed ? color.surfaceSunken : 'transparent',
        })}
      >
        {job.is_featured ? (
          <View style={{ flexDirection: 'row' }}>
            <Tag label={t('featured')} tone="gold" />
          </View>
        ) : null}
        <Text variant="h3" numberOfLines={2}>
          {job.title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
          <Text variant="bodySm" tone="inkMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {job.company_name}
          </Text>
          {job.company_verified ? (
            <View accessibilityLabel={t('verified')} accessible>
              <Icon name="shield-check" size={16} color={color.brandGreen} />
            </View>
          ) : null}
        </View>
        {where ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            <Icon name="map-pin" size={16} color={color.inkMuted} />
            <Text variant="bodySm" tone="inkMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {where}
            </Text>
          </View>
        ) : null}
        <Text variant="label" tone={job.salary_disclosed ? 'brandGreen' : 'inkMuted'}>
          {pay}
        </Text>
        {tags.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[1] }}>
            {tags.map((x) => (
              <Tag key={x} label={x} />
            ))}
          </View>
        ) : null}
        <Text variant="caption" tone="inkSubtle">
          {posted(job.published_at)}
        </Text>
        {reasons?.length ? (
          <View
            style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[1] }}
            testID={`reasons-${job.id}`}
          >
            <Icon name="star" size={16} color={color.brandGreen} />
            <Text variant="caption" tone="brandGreen" weight={600} style={{ flexShrink: 1 }}>
              {tr('prefix', { reasons: reasons.map((r) => tr(r)).join(' · ') })}
            </Text>
          </View>
        ) : null}
      </Pressable>

      <View style={{ gap: space[2], paddingHorizontal: space[4], paddingBottom: space[4] }}>
        <ApplyAction job={job} state={applyState} onApply={() => setApplying(true)} />
        <Button
          variant="secondary"
          label={t('viewDetails')}
          accessibilityLabel={`${t('viewDetails')}: ${job.title}`}
          onPress={() => openJob(job.id)}
          testID={`view-${job.id}`}
        />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${saved ? t('unsave') : t('save')}: ${job.title}`}
        accessibilityState={{ selected: saved }}
        onPress={onToggleSaved}
        testID={`save-${job.id}`}
        hitSlop={4}
        style={{
          position: 'absolute',
          top: space[2],
          right: space[2],
          width: size.touchMin,
          height: size.touchMin,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="bookmark" color={saved ? color.brandGreen : color.inkSubtle} />
      </Pressable>

      {applying ? <ApplySheet job={job} onClose={() => setApplying(false)} /> : null}
    </View>
  );
}
