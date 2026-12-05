import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fmtDate } from '@/lib/format';
import { OpBanner, qs, StatusBadge, TabNav } from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { Badge, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Data requests' };
export const dynamic = 'force-dynamic';

const FILTERS = ['open', 'closed', 'all'] as const;

interface Row {
  id: string;
  user_id: string;
  type: string;
  status: string;
  source: string;
  identity_status: string;
  due_at: string;
  created_at: string;
  overdue: boolean;
  subject_role: string;
  subject_name: string | null;
  subject_status: string;
}

/** Deletion, access (export) and correction requests, soonest due first (data_requests.manage). */
export default async function DataRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'data_requests.manage')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const filter = (FILTERS as readonly string[]).includes(sp.filter ?? '') ? (sp.filter as (typeof FILTERS)[number]) : 'open';
  const res = await adminRead<Row[]>('admin_data_requests', { p_status: filter });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const items = res.data;

  return (
    <>
      <PageHeader title={t('admin.dataRequests.title')} />
      <p className="portal-muted portal-gap">{t('admin.dataRequests.intro')}</p>
      <OpBanner t={t} done={sp.done} error={sp.error} />
      <TabNav
        label={t('admin.dataRequests.tabsLabel')}
        current={filter}
        tabs={FILTERS.map((x) => ({
          key: x,
          label: t(`admin.dataRequests.filter.${x}`),
          href: `/data-requests${qs({ filter: x === 'open' ? undefined : x })}`,
        }))}
      />
      {items.length === 0 ? (
        <EmptyState icon="download" title={t('admin.dataRequests.emptyTitle')} body={t(`admin.dataRequests.empty.${filter}`)} />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.dataRequests.col.request')}</th>
                  <th scope="col">{t('admin.dataRequests.col.person')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col">{t('admin.dataRequests.col.identity')}</th>
                  <th scope="col">{t('admin.dataRequests.col.due')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/data-requests/${r.id}`} className="sm-link">
                        {t(`admin.dataRequests.type.${r.type}`)}
                      </Link>
                      <div className="sm-table__sub">
                        {t(`admin.dataRequests.source.${r.source}`)} · {fmtDate(r.created_at)}
                      </div>
                    </td>
                    <td>
                      {r.subject_name || t('admin.candidates.noName')}
                      <div className="sm-table__sub">
                        {t(`admin.common.role.${r.subject_role}`)} · {t(`admin.statuses.${r.subject_status}`)}
                      </div>
                    </td>
                    <td>
                      <StatusBadge t={t} status={r.status} />
                    </td>
                    <td>{t(`admin.dataRequests.identity.${r.identity_status}`)}</td>
                    <td>
                      {fmtDate(r.due_at)} {r.overdue ? <Badge tone="rejected">{t('admin.dataRequests.overdue')}</Badge> : null}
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
