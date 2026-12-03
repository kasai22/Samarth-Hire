// DS JobCard (Android): title, employer (+ verified), area · type of work, pay, tags, posted date
// and a bookmark. The whole card opens the job; the bookmark is its own 48dp target.
import { Pressable, View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { useLabel, useReferenceData } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { Icon, Text } from '@/ui/primitives';
import { useJobText } from './hooks';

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

export function JobCard({
  job,
  saved,
  onPress,
  onToggleSaved,
}: {
  job: api.JobCard;
  saved: boolean;
  onPress: () => void;
  onToggleSaved: () => void;
}) {
  const t = useTranslations('employee.jobs.card');
  const { color, space, radius, size } = useTheme();
  const label = useLabel();
  const reference = useReferenceData().data;
  const { salary, posted } = useJobText();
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
        onPress={onPress}
        testID={`job-${job.id}`}
        style={({ pressed }) => ({
          padding: space[4],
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
      </Pressable>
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
    </View>
  );
}
