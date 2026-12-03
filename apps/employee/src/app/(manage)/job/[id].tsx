// Job detail (E-04, brief §8): everything the employer published, a no-fees safety note, save,
// share and report. A job that is no longer listed shows a neutral "no longer available" state
// (never the old details). Applying arrives with slice S6.
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Share, View } from 'react-native';
import { useTranslations } from 'use-intl';

import * as api from '@/lib/api';
import { toDisplayDate } from '@/lib/format';
import { useJob, useJobText, useToggleSaved } from '@/features/jobs/hooks';
import { ReportSheet } from '@/features/jobs/ReportSheet';
import { useErrorMessage, useLabel, useReferenceData } from '@/features/onboarding/hooks';
import { useTheme } from '@/providers/AppProviders';
import { FormScreen } from '@/ui/chrome';
import { Section } from '@/ui/forms';
import { Banner, Button, EmptyState, Icon, Text } from '@/ui/primitives';

const back = () => (router.canGoBack() ? router.back() : router.replace('/jobs'));

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  const { space } = useTheme();
  if (!value) return null;
  return (
    <View style={{ gap: space[1] }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="caption" tone="inkMuted">
        {label}
      </Text>
      <Text variant="body">{value}</Text>
    </View>
  );
}

function Detail({ job, saved }: { job: api.JobDetail; saved: boolean }) {
  const t = useTranslations('employee.jobs');
  const { color, space } = useTheme();
  const label = useLabel();
  const message = useErrorMessage();
  const reference = useReferenceData().data;
  const { salary, posted } = useJobText();
  const toggle = useToggleSaved();
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);

  useEffect(() => {
    api.track('job_viewed', { job_id: job.id });
  }, [job.id]);

  const opt = (kind: keyof api.ReferenceData['options'], code: string | null) => {
    const o = code ? reference?.options[kind].find((x) => x.code === code) : undefined;
    return o ? label(o) : null;
  };
  const opts = (kind: keyof api.ReferenceData['options'], codes: string[]) =>
    codes
      .map((c) => opt(kind, c))
      .filter(Boolean)
      .join(', ') || null;
  const areaRow = reference?.localities.find((l) => l.id === job.locality_id);
  const area = areaRow ? label(areaRow) : null;
  const category = reference?.categories.find((c) => c.id === job.category_id);
  const benefits = [opts('benefit', job.benefit_codes), job.benefits_other]
    .filter(Boolean)
    .join(', ');

  const share = () =>
    void Share.share({
      message: t('detail.shareMessage', {
        title: job.title,
        company: job.company_name,
        area: area ?? '',
        link: Linking.createURL(`/job/${job.id}`),
      }),
    });

  return (
    <FormScreen
      title={job.title}
      subtitle={job.company_name}
      onBack={back}
      footer={
        <Button
          variant={saved ? 'secondary' : 'primary'}
          icon="bookmark"
          label={saved ? t('card.unsave') : t('card.save')}
          loading={toggle.isPending}
          testID="toggle-save"
          onPress={() => toggle.mutate({ job, saved: !saved })}
        />
      }
    >
      {toggle.error ? (
        <Banner tone="danger" icon="alert-triangle" title={message(toggle.error)} />
      ) : null}
      {reported ? <Banner tone="success" icon="check" title={t('report.done')} /> : null}

      <View style={{ gap: space[2] }}>
        {job.company_verified ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            <Icon name="shield-check" size={18} color={color.brandGreen} />
            <Text variant="bodySm" tone="brandGreen" weight={600}>
              {t('card.verified')}
            </Text>
          </View>
        ) : null}
        <Text variant="h2" tone={job.salary_disclosed ? 'brandGreen' : 'inkMuted'}>
          {salary(job)}
        </Text>
        {area || category ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            <Icon name="map-pin" size={18} color={color.inkMuted} />
            <Text variant="body" tone="inkMuted" style={{ flexShrink: 1 }}>
              {[area, category ? label(category) : null].filter(Boolean).join(' · ')}
            </Text>
          </View>
        ) : null}
        <Text variant="bodySm" tone="inkSubtle">
          {[posted(job.published_at), t('card.openings', { count: job.vacancies })].join(' · ')}
        </Text>
        {job.application_deadline ? (
          <Text variant="bodySm" weight={600}>
            {t('detail.applyBy', { date: toDisplayDate(job.application_deadline) })}
          </Text>
        ) : null}
      </View>

      <Banner tone="info" icon="shield-check" title={t('detail.noFees')} />

      {job.description ? (
        <Section title={t('detail.about')}>
          <Text variant="body">{job.description}</Text>
        </Section>
      ) : null}

      <Section title={t('detail.requirements')}>
        <Row
          label={t('detail.education')}
          value={opt('education', job.education_min_code) ?? t('detail.notSpecified')}
        />
        <Row
          label={t('detail.experience')}
          value={opt('experience_band', job.experience_code) ?? t('detail.notSpecified')}
        />
        <Row label={t('detail.skills')} value={opts('skill', job.skill_codes)} />
      </Section>

      <Section title={t('detail.work')}>
        <Row label={t('detail.jobType')} value={opt('employment_type', job.employment_type_code)} />
        <Row label={t('detail.shifts')} value={opts('shift', job.shift_codes)} />
        <Row label={t('detail.timing')} value={job.shift_timing} />
        <Row label={t('detail.hours')} value={job.working_hours} />
      </Section>

      {benefits ? (
        <Section title={t('detail.benefits')}>
          <Text variant="body">{benefits}</Text>
        </Section>
      ) : null}

      <Section title={t('detail.location')}>
        <Row label={t('sheet.area')} value={area} />
        <Row label={t('detail.location')} value={job.address_text} />
      </Section>

      <View style={{ gap: space[2] }}>
        <Button variant="secondary" icon="share" label={t('detail.share')} onPress={share} />
        <Button
          variant="ghost"
          icon="flag"
          label={t('detail.report')}
          testID="report-job"
          onPress={() => setReporting(true)}
        />
      </View>
      {reporting ? (
        <ReportSheet
          jobId={job.id}
          onClose={() => setReporting(false)}
          onDone={() => {
            setReporting(false);
            setReported(true);
          }}
        />
      ) : null}
    </FormScreen>
  );
}

export default function JobDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTranslations('employee.jobs');
  const tc = useTranslations('common');
  const { color } = useTheme();
  const message = useErrorMessage();
  const job = useJob(id);
  const toggle = useToggleSaved();

  if (job.isPending) {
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
  if (job.error || !job.data.available) {
    return (
      <FormScreen title="" onBack={back}>
        <EmptyState
          icon={job.error ? 'wifi-off' : 'briefcase'}
          title={job.error ? tc('states.errorTitle') : t('detail.unavailableTitle')}
          body={job.error ? message(job.error) : t('detail.unavailableBody')}
          action={
            job.error ? (
              <Button label={tc('actions.retry')} onPress={() => void job.refetch()} />
            ) : (
              <View style={{ gap: 8 }}>
                {job.data.saved ? (
                  <Button
                    variant="secondary"
                    icon="trash"
                    label={t('card.unsave')}
                    onPress={() => toggle.mutate({ job: { id }, saved: false })}
                  />
                ) : null}
                <Button label={t('detail.backToJobs')} onPress={() => router.replace('/jobs')} />
              </View>
            )
          }
        />
      </FormScreen>
    );
  }
  return <Detail job={job.data.job} saved={job.data.saved} />;
}
