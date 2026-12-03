// Report this job (E-17, EMP-019): reason from the report_reason list, optional details (needed for
// "Something else"). The server keeps one open report per person and job and rate-limits reports.
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { useErrorMessage, useLabel, useReferenceData } from '@/features/onboarding/hooks';
import { Sheet } from '@/ui/chrome';
import { ChoiceGroup, TextField } from '@/ui/forms';
import { Banner, Button } from '@/ui/primitives';

export function ReportSheet({
  jobId,
  onClose,
  onDone,
}: {
  jobId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations('employee.jobs.report');
  const tv = useTranslations('validation');
  const label = useLabel();
  const message = useErrorMessage();
  const reasons = useReferenceData().data?.options.report_reason ?? [];
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const send = useMutation({
    mutationFn: () => api.reportJob(jobId, reason!, details),
    onSuccess: onDone,
  });
  const needsDetails = reason === 'other' && details.trim().length < 10;

  return (
    <Sheet
      visible
      title={t('title')}
      onClose={onClose}
      testID="report-sheet"
      footer={
        <Button
          variant="danger"
          icon="flag"
          label={t('submit')}
          loading={send.isPending}
          testID="send-report"
          onPress={() => {
            setSubmitted(true);
            if (reason && !needsDetails) send.mutate();
          }}
        />
      }
    >
      {send.error ? (
        <Banner tone="danger" icon="alert-triangle" title={message(send.error)} />
      ) : null}
      <ChoiceGroup
        label={t('reason')}
        options={reasons.map((r) => ({ value: r.code, label: label(r) }))}
        value={reason}
        onChange={setReason}
        error={submitted && !reason ? tv('required') : null}
        required
      />
      <TextField
        label={t('details')}
        helper={t('detailsHelper')}
        value={details}
        onChangeText={setDetails}
        maxLength={1000}
        multiline
        optional={reason !== 'other'}
        required={reason === 'other'}
        error={submitted && needsDetails ? message(new api.ApiError('description_required')) : null}
        testID="report-details"
      />
    </Sheet>
  );
}
