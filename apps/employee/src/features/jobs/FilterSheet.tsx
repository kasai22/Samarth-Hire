// Filters & sort sheet (E-03): edits a draft, shows the live match count on the apply button
// ("Show 12 jobs"), and applies only on that button. Reset clears the draft. The parent mounts it
// only while open, so every opening starts from the applied filters.
import { useState } from 'react';
import { View } from 'react-native';
import { useTranslations } from 'use-intl';

import type * as api from '@/lib/api';
import { formatRupees } from '@/lib/format';
import { useLabel, useReferenceData } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { Sheet } from '@/ui/chrome';
import { ChipGroup, SelectField } from '@/ui/forms';
import { Button } from '@/ui/primitives';
import { useJobCount } from './hooks';

const PAY_STEPS = [10000, 15000, 20000, 25000] as const;
const POSTED_DAYS = [1, 3, 7] as const;
const SORTS: api.JobSort[] = ['relevant', 'newest', 'salary'];

export function FilterSheet({
  visible,
  filters,
  sort,
  onClose,
  onApply,
}: {
  visible: boolean;
  filters: api.JobFilters;
  sort: api.JobSort;
  onClose: () => void;
  onApply: (filters: api.JobFilters, sort: api.JobSort) => void;
}) {
  const t = useTranslations('employee.jobs');
  const label = useLabel();
  const { space } = useTheme();
  const reference = useReferenceData().data;
  const [draft, setDraft] = useState(filters);
  const [draftSort, setDraftSort] = useState(sort);
  const count = useJobCount(draft, visible);

  const set = (patch: Partial<api.JobFilters>) => setDraft((d) => ({ ...d, ...patch }));
  const opts = (kind: keyof api.ReferenceData['options']) =>
    (reference?.options[kind] ?? []).map((o) => ({ value: o.code, label: label(o) }));
  const sectorName = (id: string | null) => {
    const s = reference?.sectors.find((x) => x.id === id);
    return s ? label(s) : undefined;
  };

  return (
    <Sheet
      visible={visible}
      title={t('sheet.title')}
      onClose={onClose}
      testID="filter-sheet"
      footer={
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <View style={{ flex: 1 }}>
            <Button
              variant="secondary"
              label={t('sheet.reset')}
              onPress={() => {
                setDraft({ q: filters.q });
                setDraftSort('relevant');
              }}
            />
          </View>
          <View style={{ flex: 2 }}>
            <Button
              label={count.data == null ? t('filters') : t('sheet.apply', { count: count.data })}
              loading={count.isFetching && count.data == null}
              testID="apply-filters"
              onPress={() => onApply(draft, draftSort)}
            />
          </View>
        </View>
      }
    >
      <ChipGroup
        label={t('sort')}
        single
        options={SORTS.map((s) => ({ value: s, label: t(`sortOptions.${s}`) }))}
        values={[draftSort]}
        onChange={([v]) => setDraftSort((v as api.JobSort) ?? 'relevant')}
      />
      <SelectField
        label={t('sheet.category')}
        placeholder={t('sheet.payAny')}
        options={(reference?.categories ?? []).map((c) => ({
          value: c.id,
          label: label(c),
          hint: sectorName(c.sector_id),
        }))}
        values={draft.category_ids ?? []}
        onChangeMany={(v) => set({ category_ids: v })}
        testID="filter-category"
      />
      <SelectField
        label={t('sheet.area')}
        placeholder={t('sheet.payAny')}
        options={(reference?.localities ?? []).map((l) => ({
          value: l.id,
          label: label(l),
          hint: l.pincode ?? undefined,
        }))}
        values={draft.locality_ids ?? []}
        onChangeMany={(v) => set({ locality_ids: v })}
        testID="filter-area"
      />
      <ChipGroup
        label={t('sheet.pay')}
        single
        options={[
          { value: '0', label: t('sheet.payAny') },
          ...PAY_STEPS.map((p) => ({
            value: String(p),
            label: t('sheet.payAtLeast', { amount: formatRupees(p).replace('₹', '') }),
          })),
        ]}
        values={[String(draft.salary_min ?? 0)]}
        onChange={([v]) => set({ salary_min: Number(v) || undefined })}
      />
      <ChipGroup
        label={t('sheet.experience')}
        options={opts('experience_band')}
        values={draft.experience_codes ?? []}
        onChange={(v) => set({ experience_codes: v })}
      />
      <ChipGroup
        label={t('sheet.jobType')}
        options={opts('employment_type')}
        values={draft.employment_types ?? []}
        onChange={(v) => set({ employment_types: v })}
      />
      <ChipGroup
        label={t('sheet.shift')}
        options={opts('shift')}
        values={draft.shift_codes ?? []}
        onChange={(v) => set({ shift_codes: v })}
      />
      <ChipGroup
        label={t('sheet.posted')}
        single
        options={[
          { value: '0', label: t('sheet.postedAny') },
          ...POSTED_DAYS.map((d) => ({
            value: String(d),
            label: t('sheet.postedDays', { days: d }),
          })),
        ]}
        values={[String(draft.posted_within_days ?? 0)]}
        onChange={([v]) => set({ posted_within_days: Number(v) || undefined })}
      />
    </Sheet>
  );
}
