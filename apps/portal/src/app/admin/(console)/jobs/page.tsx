import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JOB_STATUSES } from '@samarth/shared';
import { fmtDate, fmtNumber } from '@/lib/format';
import { FilterSelect, FilterText, Pager, qs, StatusBadge } from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT, intParam } from '@/server/admin-data';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Jobs' };
export const dynamic = 'force-dynamic';

const LIMIT = 50;
const STATUS = JOB_STATUSES.filter((s) => s !== 'draft');

interface Row {
  id: string;
  title: string;
  company_id: string;
  company_name: string;
  status: string;
  published_at: string | null;
  expires_at: string | null;
  open_reports: number;
  applications: number;
}

/** Every non-draft listing, reported ones first; the moderation queue is ?reported=1 (jobs.read). */
export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; reported?: string; offset?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'jobs.read')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const status = (STATUS as readonly string[]).includes(sp.status ?? '') ? sp.status : undefined;
  const reported = sp.reported === '1' ? '1' : undefined;
  const q = (sp.q ?? '').slice(0, 120) || undefined;
  const offset = intParam(sp.offset, 0, 100000, 0);
  const res = await adminRead<{ total: number; items: Row[] }>('admin_jobs', {
    p_query: q ?? null,
    p_status: status ?? null,
    p_reported: reported === '1',
    p_limit: LIMIT,
    p_offset: offset,
  });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const { total, items } = res.data;

  return (
    <>
      <PageHeader title={t('admin.jobs.title')} />
      <form className="portal-filters portal-gap" action="/jobs" method="get" role="search">
        <FilterText id="f-q" name="q" label={t('admin.jobs.search')} value={q} placeholder={t('admin.jobs.searchHint')} />
        <FilterSelect
          id="f-status"
          name="status"
          label={t('admin.common.status')}
          any={t('admin.common.any')}
          value={status}
          options={STATUS.map((v) => ({ value: v, label: t(`admin.statuses.${v}`) }))}
        />
        <FilterSelect
          id="f-reported"
          name="reported"
          label={t('admin.jobs.reportedFilter')}
          any={t('admin.common.any')}
          value={reported}
          options={[{ value: '1', label: t('admin.jobs.reportedOnly') }]}
        />
        <div className="portal-form__actions">
          <button type="submit" className="sm-btn sm-btn--primary sm-btn--sm">
            {t('admin.common.apply')}
          </button>
          <Link href="/jobs" className="sm-btn sm-btn--ghost sm-btn--sm">
            {t('admin.common.reset')}
          </Link>
        </div>
      </form>
      {items.length === 0 ? (
        <EmptyState icon="file" title={t('admin.jobs.emptyTitle')} body={t('admin.common.emptyFiltered')} />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.jobs.col.job')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col" className="sm-num">{t('admin.jobs.col.openReports')}</th>
                  <th scope="col" className="sm-num">{t('admin.jobs.col.applications')}</th>
                  <th scope="col">{t('admin.jobs.col.published')}</th>
                  <th scope="col">{t('admin.jobs.col.expires')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <Link href={`/jobs/${j.id}`} className="sm-link">
                        {j.title || t('admin.jobs.untitled')}
                      </Link>
                      <div className="sm-table__sub">
                        <Link href={`/employers/${j.company_id}`} className="sm-link">
                          {j.company_name}
                        </Link>
                      </div>
                    </td>
                    <td>
                      <StatusBadge t={t} status={j.status} />
                    </td>
                    <td className="sm-num">{fmtNumber(j.open_reports)}</td>
                    <td className="sm-num">{fmtNumber(j.applications)}</td>
                    <td>{fmtDate(j.published_at)}</td>
                    <td>{fmtDate(j.expires_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager t={t} total={total} offset={offset} limit={LIMIT} href={(o) => `/jobs${qs({ q, status, reported, offset: o })}`} />
        </section>
      )}
    </>
  );
}
