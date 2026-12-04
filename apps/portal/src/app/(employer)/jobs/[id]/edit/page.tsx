import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { todayInIndia } from '@/lib/format';
import { jobFormDefaults, lockedFormFields } from '@/lib/job-form';
import { withProposal } from '@/lib/job-revisions';
import { saveJob } from '@/features/jobs/actions';
import { JobForm, type JobFormDefaults } from '@/features/jobs/JobForm';
import { requireCompany } from '@/server/employer';
import { getJobFormOptions } from '@/server/job-options';
import { getEmployerJob, getJobRevisions } from '@/server/jobs';
import { AccessDenied, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Edit job' };

const EDITABLE = new Set(['draft', 'active', 'paused']);

/** Edit a draft or live job. Live jobs with applications show the D-16 locked fields read-only. */
export default async function EditJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ duplicated?: string }>;
}) {
  await requireCompany();
  const t = await getTranslator();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const detail = await getEmployerJob(id);
  if (!detail) notFound();
  const { job } = detail;
  if (!detail.can.manage) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  if (!EDITABLE.has(job.status)) {
    return (
      <AccessDenied title={t('employer.jobs.errors.notEditableTitle')} body={t('employer.jobs.errors.notEditable')} />
    );
  }
  const [options, revisions] = await Promise.all([getJobFormOptions(), getJobRevisions(job.id)]);
  const open = job.status === 'draft' ? null : (revisions?.open ?? null);
  return (
    <>
      <PageHeader title={t('employer.jobs.editTitle')}>
        <Link href={`/jobs/${job.id}`} className="sm-btn sm-btn--ghost">
          {t('employer.jobs.backToJob')}
        </Link>
      </PageHeader>
      {sp.duplicated === '1' ? (
        <div className="sm-banner sm-banner--success portal-gap" role="status">
          <div className="sm-banner__body">{t('employer.jobs.duplicated')}</div>
        </div>
      ) : null}
      {open ? (
        <div className="sm-banner sm-banner--info portal-gap" role="note">
          <div className="sm-banner__body">{t('employer.jobs.review.editingProposal')}</div>
        </div>
      ) : null}
      <JobForm
        action={saveJob}
        jobId={job.id}
        live={job.status !== 'draft'}
        defaults={jobFormDefaults(withProposal(job as unknown as Record<string, unknown>, open, detail.locked_fields)) as JobFormDefaults}
        options={options}
        locked={lockedFormFields(detail.locked_fields)}
        today={todayInIndia()}
      />
    </>
  );
}
