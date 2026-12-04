import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { REVISION_STATUS_BADGE, type JobRevision } from '@/lib/job-revisions';
import { ChangesTable, changeResolver, fieldName } from '@/features/jobs/ChangesTable';
import { JobEditReviewForm } from '@/features/admin/JobEditReviewForm';
import { adminCan, getAdminContext } from '@/server/admin';
import { getJobFormOptions } from '@/server/job-options';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';
import { Badge, LoadError, PageHeader } from '@/ui/States';
import { reviewJobEdit } from '../actions';

export const metadata: Metadata = { title: 'Job edit' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Detail {
  revision: JobRevision & { reviewed_by_name: string | null };
  job: {
    id: string;
    title: string | null;
    status: string;
    version: number;
    has_applications: boolean;
  };
  company: { id: string; name: string; verification_state: string; account_status: string };
  locked_fields: string[];
  history: JobRevision[];
  can_moderate: boolean;
}

/** One edit: live values next to proposed ones, and the decision (jobs.moderate, D-98). */
export default async function JobEditPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'jobs.moderate') && !adminCan(ctx, 'jobs.read')) notFound();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await getTranslator();
  const supabase = await userClient();
  const res = supabase ? await supabase.rpc('admin_job_revision', { p_revision: id }) : null;
  if (!res || res.error) {
    logger.error('admin.job_edit_load_failed', { code: res?.error?.code });
    return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  }
  if (!res.data) notFound();
  const d = res.data as Detail;
  const r = d.revision;
  const resolve = changeResolver(await getJobFormOptions());
  const open = r.status === 'pending' || r.status === 'clarification_requested';
  const lockedNow = Object.keys(r.changes).filter((f) => d.locked_fields.includes(f));

  return (
    <>
      <PageHeader title={d.job.title || t('employer.jobs.untitled')}>
        <Badge tone={REVISION_STATUS_BADGE[r.status]}>
          {t(`employer.jobs.review.status.${r.status}`)}
        </Badge>
      </PageHeader>
      <p className="portal-gap">
        <Link href="/job-edits" className="sm-link">
          {t('admin.jobEdits.back')}
        </Link>
      </p>
      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="edit-about">
          <h2 id="edit-about" className="portal-h2">
            {t('admin.jobEdits.aboutTitle')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('admin.jobEdits.col.company')}</dt>
            <dd>
              {d.company.name}
              <div className="sm-table__sub">
                {d.company.verification_state} · {d.company.account_status}
              </div>
            </dd>
            <dt>{t('admin.jobEdits.col.jobStatus')}</dt>
            <dd>{t(`employer.jobs.status.${d.job.status}` as 'employer.jobs.status.active')}</dd>
            <dt>{t('admin.jobEdits.col.kind')}</dt>
            <dd>{t(`employer.jobs.review.kind.${r.classification}`)}</dd>
            <dt>{t('admin.jobEdits.col.submitted')}</dt>
            <dd>
              {fmtDateTime(r.submitted_at)} · {r.submitted_by_name ?? '—'}
            </dd>
            {r.reviewed_at ? (
              <>
                <dt>{t('admin.jobEdits.col.reviewed')}</dt>
                <dd>
                  {fmtDateTime(r.reviewed_at)} · {r.reviewed_by_name ?? '—'}
                  {r.review_reason ? <div className="sm-table__sub">{r.review_reason}</div> : null}
                  {r.clarification_note ? (
                    <div className="sm-table__sub">{r.clarification_note}</div>
                  ) : null}
                </dd>
              </>
            ) : null}
          </dl>
          {r.paused_listing ? (
            <p className="portal-muted">{t('admin.jobEdits.pausedNote')}</p>
          ) : null}
          {lockedNow.length ? (
            <div className="sm-banner sm-banner--warning" role="note">
              <div className="sm-banner__body">
                {t('admin.jobEdits.lockedNote', {
                  fields: lockedNow.map((f) => fieldName(t, f)).join(', '),
                })}
              </div>
            </div>
          ) : null}
        </section>
        <section className="shell-card portal-pad" aria-labelledby="edit-decision">
          <h2 id="edit-decision" className="portal-h2">
            {t('admin.jobEdits.decisionTitle')}
          </h2>
          {open && d.can_moderate ? (
            <JobEditReviewForm action={reviewJobEdit} revisionId={r.id} />
          ) : (
            <p className="portal-muted">
              {open ? t('admin.jobEdits.readOnly') : t('admin.jobEdits.decided')}
            </p>
          )}
        </section>
      </div>
      <section className="shell-card portal-gap" aria-labelledby="edit-changes">
        <div className="sm-tablebar">
          <h2 id="edit-changes" className="sm-tablebar__title">
            {t('admin.jobEdits.changesTitle')}
          </h2>
        </div>
        <ChangesTable
          revision={r}
          resolve={resolve}
          liveLabel={t('admin.jobEdits.col.before')}
          newLabel={t('admin.jobEdits.col.after')}
        />
      </section>
    </>
  );
}
