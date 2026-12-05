import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fmtDate, fmtNumber } from '@/lib/format';
import { Pager, qs, StatusBadge, TabNav } from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT, intParam } from '@/server/admin-data';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Reports' };
export const dynamic = 'force-dynamic';

const LIMIT = 50;
const TABS = ['open', 'escalated', 'closed', 'all'] as const;

interface Row {
  id: string;
  target_type: 'job' | 'company' | 'candidate';
  target_id: string;
  target_label: string | null;
  company_name: string | null;
  target_status: string | null;
  reason_code: string;
  status: string;
  reporter_role: string;
  created_at: string;
  reports_on_target: number;
}

const targetHref = (r: Row) =>
  r.target_type === 'job' ? `/jobs/${r.target_id}` : r.target_type === 'company' ? `/employers/${r.target_id}` : `/candidates/${r.target_id}`;

/** Report queue: open (escalated first, then oldest), escalated, closed, all (reports.manage). */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; offset?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'reports.manage')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const tab = (TABS as readonly string[]).includes(sp.status ?? '') ? (sp.status as (typeof TABS)[number]) : 'open';
  const offset = intParam(sp.offset, 0, 100000, 0);
  const res = await adminRead<{ total: number; items: Row[] }>('admin_reports', {
    p_status: tab,
    p_limit: LIMIT,
    p_offset: offset,
  });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const { total, items } = res.data;

  return (
    <>
      <PageHeader title={t('admin.reports.title')} />
      <TabNav
        label={t('admin.reports.tabsLabel')}
        current={tab}
        tabs={TABS.map((x) => ({
          key: x,
          label: t(`admin.reports.tab.${x}`),
          href: `/reports${qs({ status: x === 'open' ? undefined : x })}`,
        }))}
      />
      {items.length === 0 ? (
        <EmptyState icon="flag" title={t('admin.reports.emptyTitle')} body={t(`admin.reports.empty.${tab}`)} />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.reports.col.reason')}</th>
                  <th scope="col">{t('admin.reports.col.target')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col" className="sm-num">{t('admin.reports.col.onTarget')}</th>
                  <th scope="col">{t('admin.reports.col.received')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/reports/${r.id}`} className="sm-link">
                        {t(`admin.reports.reason.${r.reason_code}`)}
                      </Link>
                      <div className="sm-table__sub">{t(`admin.common.role.${r.reporter_role}`)}</div>
                    </td>
                    <td>
                      <span className="sm-table__sub">{t(`admin.reports.targetType.${r.target_type}`)}</span>{' '}
                      <Link href={targetHref(r)} className="sm-link">
                        {r.target_label || '—'}
                      </Link>
                      {r.company_name ? <div className="sm-table__sub">{r.company_name}</div> : null}
                      {r.target_status ? <StatusBadge t={t} status={r.target_status} /> : null}
                    </td>
                    <td>
                      <StatusBadge t={t} status={r.status} />
                    </td>
                    <td className="sm-num">{fmtNumber(r.reports_on_target)}</td>
                    <td>{fmtDate(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            t={t}
            total={total}
            offset={offset}
            limit={LIMIT}
            href={(o) => `/reports${qs({ status: tab === 'open' ? undefined : tab, offset: o })}`}
          />
        </section>
      )}
    </>
  );
}
