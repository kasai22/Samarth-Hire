// Apply confirm sheet (E-08, EMP-012/013): lists exactly what the employer will see (D-12), then
// sends the application with an idempotency key made when the sheet opened, so double taps and
// retries can never apply twice. Ends on "Application sent", "already applied" or "job closed".
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { timestampToDisplayDate } from '@/lib/format';
import { useErrorMessage, useProfile } from '@/features/onboarding/hooks';
import { PushPrompt } from '@/features/notifications/PushPrompt';
import { useTheme } from '@/providers/AppProviders';
import { Sheet } from '@/ui/chrome';
import { Banner, Button, Icon, Text } from '@/ui/primitives';
import { useApply } from './hooks';
import { SharedDetails, snapshotFromProfile } from './SharedDetails';

type Job = Pick<api.JobCard, 'id' | 'title' | 'company_name'>;

function Outcome({
  icon,
  title,
  body,
}: {
  icon: 'check' | 'info-circle';
  title: string;
  body: string;
}) {
  const { color, space } = useTheme();
  return (
    <View
      style={{ alignItems: 'center', gap: space[3], paddingVertical: space[4] }}
      accessibilityLiveRegion="polite"
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.successBg,
        }}
      >
        <Icon name={icon} size={32} color={color.success} />
      </View>
      <Text variant="h3" accessibilityRole="header" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      <Text variant="body" tone="inkMuted" style={{ textAlign: 'center' }}>
        {body}
      </Text>
    </View>
  );
}

export function ApplySheet({ job, onClose }: { job: Job; onClose: () => void }) {
  const t = useTranslations('employee.apply');
  const tc = useTranslations('common');
  const { color, space } = useTheme();
  const message = useErrorMessage();
  const profile = useProfile();
  const apply = useApply();
  // One key per attempt: a retry after a timeout reuses it and gets the same application back.
  const [key] = useState(api.newRequestKey);

  useEffect(() => {
    api.track('application_started', { job_id: job.id });
  }, [job.id]);

  const result = apply.data;
  const closed = (apply.error as api.ApiError | null)?.code === 'job_closed';
  const viewApplications = () => {
    onClose();
    router.navigate('/applications');
  };

  const footer = result ? (
    <View style={{ gap: space[2] }}>
      <Button label={t('viewApplications')} onPress={viewApplications} testID="view-applications" />
      <Button variant="ghost" label={t('done')} onPress={onClose} testID="apply-done" />
    </View>
  ) : closed ? (
    <Button
      variant="secondary"
      label={tc('actions.close')}
      onPress={onClose}
      testID="apply-close"
    />
  ) : (
    <Button
      icon="send"
      label={t('send')}
      loading={apply.isPending}
      disabled={!profile.data}
      onPress={() => apply.mutate({ jobId: job.id, key })}
      testID="send-application"
    />
  );

  return (
    <Sheet
      visible
      title={result ? job.title : t('title')}
      onClose={onClose}
      testID="apply-sheet"
      footer={footer}
    >
      {result ? (
        result.existing ? (
          <Outcome
            icon="info-circle"
            title={t('alreadyTitle')}
            body={t('alreadyBody', {
              date: timestampToDisplayDate(result.application.applied_at),
            })}
          />
        ) : (
          <>
            <Outcome
              icon="check"
              title={t('sentTitle')}
              body={t('sentBody', { company: job.company_name })}
            />
            <PushPrompt compact />
          </>
        )
      ) : closed ? (
        <Banner tone="warning" icon="alert-triangle" title={message(apply.error)} />
      ) : (
        <>
          <View style={{ gap: space[1] }}>
            <Text variant="label">{job.title}</Text>
            <Text variant="bodySm" tone="inkMuted">
              {job.company_name}
            </Text>
          </View>
          {apply.error ? (
            <Banner tone="danger" icon="alert-triangle" title={message(apply.error)} />
          ) : null}
          <Text variant="body">{t('intro', { company: job.company_name })}</Text>
          {profile.data ? (
            <SharedDetails snapshot={snapshotFromProfile(profile.data)} />
          ) : (
            <ActivityIndicator color={color.brandGreen} accessibilityLabel={tc('states.loading')} />
          )}
          {profile.data && !profile.data.cv ? (
            <Text variant="bodySm" tone="inkMuted">
              {t('addCvHint')}
            </Text>
          ) : null}
          <Banner
            tone="info"
            icon="shield-check"
            title={t('notice', { company: job.company_name })}
          />
          <Text variant="bodySm" tone="inkMuted">
            {t('free')}
          </Text>
        </>
      )}
    </Sheet>
  );
}
