import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { formatSalaryRange } from '@samarth/shared';
import { getTranslator } from '@/i18n/server';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import { CLOSE_REASONS, JOB_STATUS_BADGE, publishChecklist } from '@/lib/job-form';
import { deleteJobDraft, duplicateJob, jobAction, setJobAssignees } from '@/features/jobs/actions';
import { AssigneesForm, CloseJobForm, JobCommand } from '@/features/jobs/JobActions';
import { JobReviewPanel } from '@/features/jobs/JobReview';
import { requireCompany } from '@/server/employer';
import { getJobFormOptions } from '@/server/job-options';
import { getEmployerJob, getJobRevisions } from '@/server/jobs';
import { labelOf } from '@/server/reference';
import { Icon } from '@/ui/Icon';
import { Badge, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Job' };

/** One job: status, lifecycle actions, publish checklist, stats, team, details and history (brief §6). */
export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; saved?: string; published?: string; review?: string; unchanged?: string }>;
}) {
  await requireCompany();
  const t = await getTranslator();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const detail = await getEmployerJob(id);
  if (!detail) notFound();
  const { job, can, stats } = detail;
  const [o, revisions] = await Promise.all([getJobFormOptions(), getJobRevisions(job.id)]);
  const editable = can.manage && ['draft', 'active', 'paused'].includes(job.status);
  const checklist = job.status === 'draft' ? publishChecklist(detail.publish_errors) : [];
  const salary = job.salary_disclosed ? formatSalaryRange(job.salary_min, job.salary_max) : null;
  const list = (opts: { value: string; label: string }[], codes: string[]) =>
    codes.length ? codes.map((c) => labelOf(opts, c)).join(', ') : '—';
  const text = (v: string | null) => (v ? <p className="portal-prewrap">{v}</p> : '—');

  const rows: [string, ReactNode][] = [
    [t('employer.jobs.form.sector'), labelOf(o.sectors, job.sector_id)],
    [t('employer.jobs.form.category'), labelOf(o.categories, job.category_id)],
    [t('employer.jobs.form.vacancies'), fmtNumber(job.vacancies)],
    [t('employer.jobs.form.employmentType'), labelOf(o.employmentTypes, job.employment_type_code)],
    [
      t('employer.jobs.form.pay'),
      salary
        ? `${salary} ${job.salary_period ? t(`employer.jobs.perPeriod.${job.salary_period}`) : ''}`
        : t('employer.jobs.payNotShown'),
    ],
    [t('employer.jobs.form.locality'), job.locality_name ?? '—'],
    [t('employer.jobs.form.address'), job.address_text ?? '—'],
    [t('employer.jobs.form.shifts'), list(o.shifts, job.shift_codes)],
    [t('employer.jobs.form.shiftTiming'), job.shift_timing ?? '—'],
    [t('employer.jobs.form.workingHours'), job.working_hours ?? '—'],
    [t('employer.jobs.form.education'), labelOf(o.education, job.education_min_code)],
    [t('employer.jobs.form.experience'), labelOf(o.experience, job.experience_code)],
    [t('employer.jobs.form.skills'), list(o.skills, job.skill_codes)],
    [
      t('employer.jobs.form.benefits'),
      [list(o.benefits, job.benefit_codes), job.benefits_other].filter((x) => x && x !== '—').join(' · ') || '—',
    ],
    [t('employer.jobs.form.deadline'), job.application_deadline ? fmtDate(job.application_deadline) : '—'],
    [t('employer.jobs.form.contactName'), job.contact_name ?? '—'],
    [t('employer.jobs.form.contactPhone'), job.contact_phone ?? '—'],
    [t('employer.jobs.form.contactEmail'), job.contact_email ?? '—'],
  ];

  return (
    <>
      <PageHeader title={job.title || t('employer.jobs.untitled')}>
        <Badge tone={JOB_STATUS_BADGE[job.status]}>{t(`employer.jobs.status.${job.status}`)}</Badge>
      </PageHeader>
      <p className="portal-gap">
        <Link href="/jobs" className="sm-link">
          {t('employer.jobs.backToList')}
        </Link>
      </p>

      {sp.created === '1' || sp.saved === '1' ? (
        <div className="sm-banner sm-banner--success portal-gap" role="status">
          <div className="sm-banner__body">
            {sp.created === '1' ? t('employer.jobs.createdBanner') : t('employer.jobs.saved')}
          </div>
        </div>
      ) : null}
      {sp.review === 'pending' || sp.review === 'paused' ? (
        <div className="sm-banner sm-banner--info portal-gap" role="status">
          <div className="sm-banner__body">
            {sp.review === 'paused' ? t('employer.jobs.review.submittedPaused') : t('employer.jobs.review.submitted')}
          </div>
        </div>
      ) : null}
      {sp.unchanged === '1' ? (
        <div className="sm-banner sm-banner--info portal-gap" role="status">
          <div className="sm-banner__body">{t('employer.jobs.review.unchanged')}</div>
        </div>
      ) : null}
      {sp.published === '1' ? (
        <div className="sm-banner sm-banner--success portal-gap" role="status">
          <div className="sm-banner__body">{t('billing.publishedWithCredit')}</div>
        </div>
      ) : null}
      {job.status === 'suspended' || job.status === 'removed' ? (
        <div className="sm-banner sm-banner--danger portal-gap" role="note">
          <div className="sm-banner__body">{t(`employer.jobs.moderated.${job.status}`)}</div>
        </div>
      ) : null}
      {job.status === 'closed' || job.status === 'expired' ? (
        <div className="sm-banner sm-banner--info portal-gap" role="note">
          <div className="sm-banner__body">{t('employer.jobs.repostHint')}</div>
        </div>
      ) : null}
      {job.status === 'payment_pending' ? (
        <div className="sm-banner sm-banner--info portal-gap" role="note">
          <div className="sm-banner__body">{t('employer.jobs.paymentPendingBody')}</div>
        </div>
      ) : null}

      {revisions && job.status !== 'draft' ? <JobReviewPanel jobId={job.id} revisions={revisions} options={o} /> : null}

      <div className="portal-actions portal-gap">
        {can.manage && can.publish && job.status === 'draft' && !checklist.length ? (
          <Link href={`/jobs/${job.id}/checkout`} className="sm-btn sm-btn--primary sm-btn--sm">
            {t('billing.publishJob')}
          </Link>
        ) : null}
        {can.manage && job.status === 'payment_pending' ? (
          <Link href={`/jobs/${job.id}/checkout`} className="sm-btn sm-btn--primary sm-btn--sm">
            {t('billing.continuePayment')}
          </Link>
        ) : null}
        {can.manage &&
        job.status === 'active' &&
        !(job.featured_until && new Date(job.featured_until) > new Date()) ? (
          <Link href={`/jobs/${job.id}/checkout?feature=1`} className="sm-btn sm-btn--secondary sm-btn--sm">
            {t('billing.featureJob')}
          </Link>
        ) : null}
        {editable ? (
          <Link href={`/jobs/${job.id}/edit`} className="sm-btn sm-btn--primary sm-btn--sm">
            <Icon name="edit" />
            {t('employer.jobs.actions.edit')}
          </Link>
        ) : null}
        {can.manage && job.status === 'active' ? (
          <JobCommand action={jobAction} jobId={job.id} command="pause" label={t('employer.jobs.actions.pause')} />
        ) : null}
        {can.manage && job.status === 'paused' ? (
          <JobCommand action={jobAction} jobId={job.id} command="resume" label={t('employer.jobs.actions.resume')} />
        ) : null}
        {can.manage && (job.status === 'active' || job.status === 'paused') ? (
          <CloseJobForm action={jobAction} jobId={job.id} />
        ) : null}
        {can.create ? (
          <JobCommand action={duplicateJob} jobId={job.id} label={t('employer.jobs.actions.duplicate')} />
        ) : null}
        {can.manage && job.status === 'draft' ? (
          <JobCommand
            action={deleteJobDraft}
            jobId={job.id}
            label={t('employer.jobs.actions.delete')}
            confirm={t('employer.jobs.actions.deleteConfirm')}
            variant="destructive"
          />
        ) : null}
      </div>

      {job.status === 'draft' ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="publish-title">
          <h2 id="publish-title" className="portal-h2">
            {t('employer.jobs.publishTitle')}
          </h2>
          {checklist.length ? (
            <>
              <p className="portal-muted">{t('employer.jobs.publishMissing')}</p>
              <ul className="portal-steps">
                {checklist.map((c) => (
                  <li key={c.field}>
                    {c.label === 'other' ? t('employer.jobs.otherField') : t(`employer.jobs.form.${c.label}`)}:{' '}
                    {t(c.message as 'validation.required')}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              <Icon name="check" /> {t('employer.jobs.publishReady')}
            </p>
          )}
          <p className="portal-muted">
            {can.publish ? t('billing.publishRuleShort') : t('employer.jobs.publishNeedsPermission')}
          </p>
        </section>
      ) : null}

      {job.status !== 'draft' ? (
        <section className="portal-stats portal-gap" aria-label={t('employer.jobs.statsTitle')}>
          <div className="sm-stat">
            <p className="sm-stat__label">{t('employer.jobs.col.applications')}</p>
            <p className="sm-stat__value">{fmtNumber(stats.applications)}</p>
          </div>
          <div className="sm-stat">
            <p className="sm-stat__label">{t('employer.jobs.newApplications')}</p>
            <p className="sm-stat__value">{fmtNumber(stats.new_applications)}</p>
          </div>
          <div className="sm-stat">
            <p className="sm-stat__label">{t('employer.jobs.col.views')}</p>
            <p className="sm-stat__value">{fmtNumber(stats.views)}</p>
          </div>
        </section>
      ) : null}
      {job.status !== 'draft' && stats.applications > 0 ? (
        <p className="portal-gap">
          <Link href={`/applicants?job=${job.id}`} className="sm-btn sm-btn--secondary sm-btn--sm">
            <Icon name="users" />
            {t('employer.applicants.viewForJob')}
          </Link>
        </p>
      ) : null}

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="details-title">
          <h2 id="details-title" className="portal-h2">
            {t('employer.jobs.detailsTitle')}
          </h2>
          <dl className="portal-dl">
            {rows.map(([k, v]) => (
              <Fragment key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </Fragment>
            ))}
          </dl>
          <h3 className="portal-h3">{t('employer.jobs.form.description')}</h3>
          {text(job.description)}
          <h3 className="portal-h3">{t('employer.jobs.form.responsibilities')}</h3>
          {text(job.responsibilities)}
          <h3 className="portal-h3">{t('employer.jobs.form.qualifications')}</h3>
          {text(job.qualifications)}
        </section>

        <div className="portal-stack">
          <section className="shell-card portal-pad" aria-labelledby="listing-title">
            <h2 id="listing-title" className="portal-h2">
              {t('employer.jobs.listingTitle')}
            </h2>
            <dl className="portal-dl">
              <dt>{t('employer.jobs.publishedAt')}</dt>
              <dd>{job.published_at ? fmtDateTime(job.published_at) : '—'}</dd>
              <dt>{t('employer.jobs.col.expires')}</dt>
              <dd>{job.expires_at ? fmtDateTime(job.expires_at) : '—'}</dd>
              <dt>{t('employer.jobs.featuredUntil')}</dt>
              <dd>{job.featured_until ? fmtDateTime(job.featured_until) : '—'}</dd>
              <dt>{t('employer.jobs.createdBy')}</dt>
              <dd>{job.created_by_name ?? '—'}</dd>
              <dt>{t('employer.jobs.col.updated')}</dt>
              <dd>
                {fmtDateTime(job.updated_at)} · {t('employer.jobs.version', { version: job.version })}
              </dd>
              {job.closed_reason_code ? (
                <>
                  <dt>{t('employer.jobs.actions.closeReason')}</dt>
                  <dd>{t(`employer.jobs.closeReasons.${job.closed_reason_code as 'filled'}`)}</dd>
                </>
              ) : null}
            </dl>
          </section>

          <section className="shell-card portal-pad" aria-labelledby="team-title">
            <h2 id="team-title" className="portal-h2">
              {t('employer.jobs.assigneesTitle')}
            </h2>
            <p className="portal-muted">{t('employer.jobs.assigneesBody')}</p>
            {can.manage ? (
              <AssigneesForm
                action={setJobAssignees}
                jobId={job.id}
                members={detail.assignable}
                selected={detail.assignees.map((a) => a.user_id)}
              />
            ) : detail.assignees.length ? (
              <ul className="portal-steps">
                {detail.assignees.map((a) => (
                  <li key={a.user_id}>
                    {a.full_name} · {t(`employer.roles.${a.role as 'recruiter'}`)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="portal-muted">{t('employer.jobs.noAssignees')}</p>
            )}
          </section>

          <section className="shell-card portal-pad" aria-labelledby="history-title">
            <h2 id="history-title" className="portal-h2">
              {t('employer.jobs.historyTitle')}
            </h2>
            {detail.history.length === 0 ? (
              <p className="portal-muted">{t('employer.jobs.noHistory')}</p>
            ) : (
              <ol className="portal-history">
                {detail.history.map((h, i) => (
                  <li key={i}>
                    <span className="portal-history__when">{fmtDateTime(h.at)}</span>
                    <span>
                      {t(`employer.jobs.status.${h.to}`)}
                      {h.actor
                        ? ` · ${h.actor}`
                        : h.actor_kind === 'system' || h.actor_kind === 'admin'
                          ? ` · ${t(`employer.jobs.actorKind.${h.actor_kind}`)}`
                          : ''}
                      {h.reason
                        ? ` · ${
                            (CLOSE_REASONS as readonly string[]).includes(h.reason)
                              ? t(`employer.jobs.closeReasons.${h.reason as 'filled'}`)
                              : h.reason
                          }`
                        : ''}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
