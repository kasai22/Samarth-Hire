import Link from 'next/link';
import type { Metadata } from 'next';
import type { JobStatus } from '@samarth/shared';
import { getTranslator } from '@/i18n/server';
import { fmtDate, fmtNumber } from '@/lib/format';
import { JOB_LIST_TABS, JOB_STATUS_BADGE, JOBS_PAGE_SIZE, parseJobListTab, parsePage } from '@/lib/job-form';
import { can, requireCompany } from '@/server/employer';
import { getEmployerJobs } from '@/server/jobs';
import { Icon } from '@/ui/Icon';
import { Badge, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Jobs' };

/** Job list (brief §6): status tabs, search, "mine", pagination. Rows are filtered by RLS / can_view_job. */
export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; mine?: string; page?: string; deleted?: string }>;
}) {
  const ctx = await requireCompany();
  const t = await getTranslator();
  const sp = await searchParams;
  const tab = parseJobListTab(sp.status);
  const q = (sp.q ?? '').trim().slice(0, 100);
  const mine = sp.mine === '1';
  const page = parsePage(sp.page);
  const list = await getEmployerJobs({
    status: tab === 'all' ? undefined : [tab as JobStatus],
    q: q || undefined,
    mine,
    limit: JOBS_PAGE_SIZE,
    offset: (page - 1) * JOBS_PAGE_SIZE,
  });
  if (!list) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;

  const href = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { status: tab === 'all' ? undefined : tab, q: q || undefined, mine: mine ? '1' : undefined, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/jobs?${s}` : '/jobs';
  };
  const allCount = Object.values(list.counts).reduce((a, b) => a + (b ?? 0), 0);
  const pages = Math.max(1, Math.ceil(list.total / JOBS_PAGE_SIZE));
  const canCreate = can(ctx, 'jobs.create');

  return (
    <>
      <PageHeader title={t('employer.jobs.title')}>
        {canCreate ? (
          <Link href="/jobs/new" className="sm-btn sm-btn--primary">
            <Icon name="plus" />
            {t('employer.jobs.new')}
          </Link>
        ) : null}
      </PageHeader>
      {sp.deleted === '1' ? (
        <div className="sm-banner sm-banner--success portal-gap" role="status">
          <div className="sm-banner__body">{t('employer.jobs.deleted')}</div>
        </div>
      ) : null}

      <section className="shell-card" aria-labelledby="jobs-title">
        <h2 id="jobs-title" className="sm-visually-hidden">
          {t('employer.jobs.title')}
        </h2>
        <nav className="sm-tabs" aria-label={t('employer.jobs.filterByStatus')}>
          {JOB_LIST_TABS.map((s) => {
            const count = s === 'all' ? allCount : (list.counts[s as JobStatus] ?? 0);
            return (
              <Link
                key={s}
                href={href({ status: s === 'all' ? undefined : s, page: undefined })}
                className="sm-tab"
                aria-selected={tab === s}
                aria-current={tab === s ? 'page' : undefined}
              >
                {t(`employer.jobs.tabs.${s}`)}
                <span className="sm-tab__count">{fmtNumber(count)}</span>
              </Link>
            );
          })}
        </nav>
        <form className="portal-filters" action="/jobs" method="get" role="search">
          {tab !== 'all' ? <input type="hidden" name="status" value={tab} /> : null}
          <div className="sm-field">
            <label className="sm-field__label" htmlFor="jobs-q">
              {t('employer.jobs.search')}
            </label>
            <input id="jobs-q" name="q" type="search" className="sm-input" defaultValue={q} maxLength={100} />
          </div>
          <label className="sm-check">
            <input type="checkbox" name="mine" value="1" defaultChecked={mine} />
            <span className="sm-check__box">
              <Icon name="check" />
            </span>
            <span>{t('employer.jobs.mine')}</span>
          </label>
          <button type="submit" className="sm-btn sm-btn--secondary">
            {t('employer.jobs.apply')}
          </button>
        </form>

        {list.items.length === 0 ? (
          <div className="portal-pad">
            <EmptyState
              icon="briefcase"
              title={q || mine || tab !== 'all' ? t('employer.jobs.emptyFiltered') : t('employer.jobs.emptyTitle')}
              body={q || mine || tab !== 'all' ? t('employer.jobs.emptyFilteredBody') : t('employer.jobs.emptyBody')}
              action={
                canCreate && !q && !mine && tab === 'all' ? (
                  <Link href="/jobs/new" className="sm-btn sm-btn--primary">
                    {t('employer.jobs.new')}
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('employer.jobs.col.title')}</th>
                  <th scope="col">{t('employer.jobs.col.status')}</th>
                  <th scope="col">{t('employer.jobs.col.applications')}</th>
                  <th scope="col">{t('employer.jobs.col.views')}</th>
                  <th scope="col">{t('employer.jobs.col.expires')}</th>
                  <th scope="col">{t('employer.jobs.col.updated')}</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <Link href={`/jobs/${j.id}`} className="sm-link">
                        {j.title || t('employer.jobs.untitled')}
                      </Link>
                      <div className="sm-table__sub">
                        {[j.locality_name, j.created_by_name && t('employer.jobs.by', { name: j.created_by_name })]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </td>
                    <td>
                      <Badge tone={JOB_STATUS_BADGE[j.status]}>{t(`employer.jobs.status.${j.status}`)}</Badge>
                      {j.featured_until && new Date(j.featured_until) > new Date() ? (
                        <div className="sm-table__sub">{t('employer.jobs.featured')}</div>
                      ) : null}
                    </td>
                    <td>
                      {fmtNumber(j.applications)}
                      {j.new_applications ? (
                        <div className="sm-table__sub">{t('employer.jobs.newCount', { count: j.new_applications })}</div>
                      ) : null}
                    </td>
                    <td>{fmtNumber(j.views)}</td>
                    <td>{j.expires_at ? fmtDate(j.expires_at) : '—'}</td>
                    <td>{fmtDate(j.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 ? (
          <nav className="portal-pad portal-spread" aria-label={t('employer.jobs.pagination')}>
            <span className="portal-muted">{t('employer.jobs.pageOf', { page, pages })}</span>
            <span className="portal-actions">
              {page > 1 ? (
                <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={href({ page: String(page - 1) })}>
                  {t('employer.jobs.prev')}
                </Link>
              ) : null}
              {page < pages ? (
                <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={href({ page: String(page + 1) })}>
                  {t('employer.jobs.next')}
                </Link>
              ) : null}
            </span>
          </nav>
        ) : null}
      </section>
    </>
  );
}
