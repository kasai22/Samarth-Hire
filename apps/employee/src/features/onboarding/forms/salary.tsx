// Screen 11 — Salary and availability: expected pay (optional) and how often, when they can join
// (required; a specific date when "Other date"), preferred shifts (optional).
import { todayIst } from '@samarth/shared';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { parseDisplayDate, toDisplayDate } from '@/lib/format';
import { useErrorMessage, useLabel, useStepSave, useSubmitLabel } from '@/features/onboarding/hooks';
import { StepFrame, WithProfileData, type StepData } from '@/features/onboarding/StepScreen';
import { ChipGroup, ChoiceGroup, TextField } from '@/ui/forms';
import { Button } from '@/ui/primitives';

type Period = 'month' | 'week' | 'day';

function SalaryForm({ profile, reference }: StepData) {
  const t = useTranslations();
  const label = useLabel();
  const message = useErrorMessage();
  const save = useStepSave('salary');
  const submitLabel = useSubmitLabel();
  const [salary, setSalary] = useState(
    profile.expected_salary_min != null ? String(profile.expected_salary_min) : '',
  );
  const [period, setPeriod] = useState<Period>(profile.salary_period ?? 'month');
  const [availability, setAvailability] = useState<string | null>(profile.availability_code);
  const [date, setDate] = useState(toDisplayDate(profile.available_from));
  const [shifts, setShifts] = useState<string[]>(profile.shift_codes ?? []);
  const [submitted, setSubmitted] = useState(false);

  const amount = salary === '' ? null : Number(salary);
  const salaryError =
    amount != null && (!Number.isInteger(amount) || amount <= 0 || amount > 1_000_000)
      ? t('validation.positiveInteger')
      : null;
  const needsDate = availability === 'other_date';
  const iso = needsDate ? parseDisplayDate(date) : null;
  const dateError = !needsDate
    ? null
    : !date
      ? submitted
        ? t('validation.required')
        : null
      : !iso
        ? t('onboarding.salary.dateFormat')
        : iso < todayIst()
          ? t('validation.deadlinePast')
          : null;

  return (
    <StepFrame
      step="salary"
      error={save.error ? message(save.error) : null}
      footer={
        <Button
          label={submitLabel}
          loading={save.isPending}
          testID="continue"
          onPress={() => {
            setSubmitted(true);
            if (!availability || salaryError || (needsDate && (!iso || dateError))) return;
            save.mutate(() =>
              api.updateProfile({
                expected_salary_min: amount,
                expected_salary_max: amount,
                salary_period: amount != null ? period : null,
                availability_code: availability,
                available_from: needsDate ? iso : null,
                shift_codes: shifts,
              }),
            );
          }}
        />
      }
    >
      <TextField
        label={t('onboarding.salary.expected')}
        helper={t('onboarding.salary.expectedHelper')}
        prefix="₹"
        value={salary}
        onChangeText={(v) => setSalary(v.replace(/\D/g, '').slice(0, 7))}
        keyboardType="number-pad"
        error={salaryError}
        optional
      />
      <ChoiceGroup
        label={t('onboarding.salary.frequency')}
        options={(['month', 'week', 'day'] as const).map((p) => ({
          value: p,
          label: t(`onboarding.salary.per.${p}`),
        }))}
        value={period}
        onChange={setPeriod}
      />
      <ChoiceGroup
        label={t('onboarding.salary.availability')}
        options={reference.options.availability.map((o) => ({ value: o.code, label: label(o) }))}
        value={availability}
        onChange={setAvailability}
        error={submitted && !availability ? t('validation.required') : null}
        required
      />
      {needsDate ? (
        <TextField
          label={t('onboarding.salary.joiningDate')}
          placeholder="DD/MM/YYYY"
          helper={t('onboarding.salary.dateFormat')}
          value={date}
          onChangeText={setDate}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          error={dateError}
          required
        />
      ) : null}
      <ChipGroup
        label={t('onboarding.salary.shifts')}
        options={reference.options.shift.map((o) => ({ value: o.code, label: label(o) }))}
        values={shifts}
        onChange={setShifts}
        optional
      />
    </StepFrame>
  );
}

export default function SalaryStep() {
  return <WithProfileData>{(d) => <SalaryForm {...d} />}</WithProfileData>;
}
