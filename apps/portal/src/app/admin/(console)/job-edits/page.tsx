import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import {
  ADMIN_REVISION_FILTERS,
  isRevisionFilter,
  REVISION_STATUS_BADGE,
  type JobRevision,
} from '@/lib/job-revisions';
import { fieldName } from '@/features/jobs/ChangesTable';
import { adminCan, getAdminContext } from '@/server/admin';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';
import { Badge, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Job edits' };

type Row = JobRevision & {
  job_title: string | null;
  job_status: string;
  company_id: string;
  company_name: string;
};

/** Live job edits: material changes awaiting review, applied minor corrections, decided edits (D-98). */
export default async function JobEditsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'jobs.moderate') && !adminCan(ctx, 'jobs.read')) notFound();
  const [t, sp] = await Promise.all([getTranslator(), searchParams]);
  const filter = isRevisionFilter(sp.filter) ? sp.filter : 'open';
  const supabase = await userClient();
  const res = supabase ? await supabase.rpc('admin_job_revisions', { p_filter: filter }) : null;
  if (!res || res.error) {
    logger.error('admin.job_edits_load_failed', { code: res?.error?.code });
    return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  }
  const items = (res.data ?? []) as Row[];

  return (
    <>
      <PageHeader title={t('admin.jobEdits.title')} />
      <p className="portal-muted portal-gap">{t('admin.jobEdits.intro')}</p>
      <nav className="portal-actions portal-gap" aria-label={t('admin.jobEdits.filterLabel')}>
        {ADMIN_REVISION_FILTERS.map((f) => (
          <Link
            key={f}
            href={`/job-edits?filter=${f}`}
            className={`sm-btn sm-btn--sm ${f === filter ? 'sm-btn--primary' : 'sm-btn--secondary'}`}
            aria-current={f === filter ? 'page' : undefined}
          >
            {t(`admin.jobEdits.filter.${f}`)}
          </Link>
        ))}
      </nav>
      {items.length === 0 ? (
        <EmptyState
          icon="check"
          title={t('admin.jobEdits.emptyTitle')}
          body={t(`admin.jobEdits.empty.${filter}`)}
        />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.jobEdits.col.submitted')}</th>
                  <th scope="col">{t('admin.jobEdits.col.job')}</th>
                  <th scope="col">{t('admin.jobEdits.col.fields')}</th>
                  <th scope="col">{t('admin.jobEdits.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {fmtDateTime(r.submitted_at)}
                      <div className="sm-table__sub">{r.submitted_by_name ?? '—'}</div>
                    </td>
                    <td>
                      <Link href={`/job-edits/${r.id}`} className="sm-link">
                        {r.job_title || t('employer.jobs.untitled')}
                      </Link>
                      <div className="sm-table__sub">{r.company_name}</div>
                    </td>
                    <td>
                      {r.fields.map((f) => fieldName(t, f)).join(', ')}
                      {r.paused_listing ? (
                        <div className="sm-table__sub">{t('admin.jobEdits.paused')}</div>
                      ) : null}
                    </td>
                    <td>
                      <Badge tone={REVISION_STATUS_BADGE[r.status]}>
                        {t(`employer.jobs.review.status.${r.status}`)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
