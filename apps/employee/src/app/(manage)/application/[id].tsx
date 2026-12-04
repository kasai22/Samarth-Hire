// Application detail (E-10, EMP-015): current status, interview details when scheduled, the status
// timeline, and exactly what was sent to the employer (the frozen snapshot, D-12). Read-only: the
// candidate cannot change a status (D-15: no withdrawal in the MVP).
import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { timestampToDisplayDate } from '@/lib/format';
import { useApplication } from '@/features/applications/hooks';
import { SharedDetails } from '@/features/applications/SharedDetails';
import { StatusBadge } from '@/features/applications/StatusBadge';
import { openJob } from '@/features/jobs/JobCard';
import { useErrorMessage } from '@/features/onboarding/hooks';
import { SummaryRow } from '@/features/onboarding/ProfileSections';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { Section } from '@/ui/forms';
import { Banner, Button, EmptyState, Text } from '@/ui/primitives';

const back = () => (router.canGoBack() ? router.back() : router.replace('/applications'));

function dateTime(ts: string): string {
  const d = new Date(ts);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return `${timestampToDisplayDate(ts)}, ${time}`;
}

export default function ApplicationDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTranslations('employee.applications');
  const tc = useTranslations('common');
  const { color, space } = useTheme();
  const message = useErrorMessage();
  const q = useApplication(id);

  if (q.isPending) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: color.surfaceCanvas }}>
        <ActivityIndicator
          size="large"
          color={color.brandGreen}
          accessibilityLabel={tc('states.loading')}
        />
      </View>
    );
  }
  if (q.error || !q.data) {
    return (
      <FormScreen title="" onBack={back}>
        <EmptyState
          icon={q.error ? 'wifi-off' : 'briefcase'}
          title={q.error ? tc('states.errorTitle') : t('detail.notFound')}
          body={q.error ? message(q.error) : ''}
          action={
            q.error ? (
              <Button label={tc('actions.retry')} onPress={() => void q.refetch()} />
            ) : (
              <Button label={t('browseJobs')} onPress={() => router.replace('/jobs')} />
            )
          }
        />
      </FormScreen>
    );
  }

  const a = q.data;
  return (
    <FormScreen title={a.job_title} subtitle={a.company_name} onBack={back}>
      <View style={{ gap: space[2] }}>
        <StatusBadge status={a.status} />
        <Text variant="bodySm" tone="inkMuted">
          {t('appliedOn', { date: timestampToDisplayDate(a.applied_at) })}
        </Text>
      </View>

      {a.status === 'rejected' ? (
        <Banner tone="info" icon="info-circle" title={t('detail.ended')} />
      ) : null}
      {a.status === 'selected' ? (
        <Banner tone="success" icon="check" title={t('detail.selected')} />
      ) : null}
      {!a.job_open && a.status !== 'rejected' && a.status !== 'selected' ? (
        <Banner tone="warning" icon="lock" title={t('detail.jobClosed')} />
      ) : null}

      {a.status === 'interview_scheduled' && (a.interview_at || a.interview_location) ? (
        <Section title={t('detail.interview')}>
          <SummaryRow
            label={t('detail.interviewAt')}
            value={a.interview_at ? dateTime(a.interview_at) : null}
          />
          <SummaryRow label={t('detail.interviewLocation')} value={a.interview_location} />
          {a.interview_note ? (
            <SummaryRow label={t('detail.interviewNote')} value={a.interview_note} />
          ) : null}
        </Section>
      ) : null}

      <Section title={t('detail.timeline')}>
        <View style={{ gap: space[3] }} testID="application-timeline">
          {a.history.map((h, i) => (
            <View key={`${h.status}-${h.at}`} style={{ flexDirection: 'row', gap: space[3] }}>
              <View style={{ alignItems: 'center', paddingTop: 6 }}>
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: i === a.history.length - 1 ? color.brandGreen : color.border,
                  }}
                />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="label">{t(`status.${h.status}`)}</Text>
                <Text variant="caption" tone="inkMuted">
                  {dateTime(h.at)}
                </Text>
              </View>
            </View>
          ))}
        </View>
        <Text variant="bodySm" tone="inkMuted">
          {t('detail.statusNote')}
        </Text>
      </Section>

      <Section title={t('detail.sent')}>
        <SharedDetails snapshot={a.snapshot} />
      </Section>

      <Button variant="secondary" label={t('detail.viewJob')} onPress={() => openJob(a.job_id)} />
    </FormScreen>
  );
}
