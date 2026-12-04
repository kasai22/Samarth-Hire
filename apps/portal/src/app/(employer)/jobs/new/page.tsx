import Link from 'next/link';
import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { todayInIndia } from '@/lib/format';
import { saveJob } from '@/features/jobs/actions';
import { JobForm } from '@/features/jobs/JobForm';
import { can, requireCompany } from '@/server/employer';
import { getJobFormOptions } from '@/server/job-options';
import { AccessDenied, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Post a job' };

/** New job draft (brief §6). Saving creates a draft; publishing needs checkout (E5). */
export default async function NewJobPage() {
  const ctx = await requireCompany();
  const t = await getTranslator();
  if (!can(ctx, 'jobs.create')) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const options = await getJobFormOptions();
  return (
    <>
      <PageHeader title={t('employer.jobs.newTitle')}>
        <Link href="/jobs" className="sm-btn sm-btn--ghost">
          {t('employer.jobs.backToList')}
        </Link>
      </PageHeader>
      <p className="portal-muted portal-gap">{t('employer.jobs.newIntro')}</p>
      <JobForm action={saveJob} defaults={{ vacancies: 1, salaryDisclosed: true }} options={options} today={todayInIndia()} />
    </>
  );
}
