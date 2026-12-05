import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { paiseToRupees } from '@/lib/admin-ops';
import { fmtDateTime } from '@/lib/format';
import { FilterText, Pager, qs, StatusBadge, TabNav } from '@/features/admin/console';
import type { OrderRow } from '@/features/admin/types';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT, intParam } from '@/server/admin-data';
import { Badge, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Orders & payments' };
export const dynamic = 'force-dynamic';

const LIMIT = 50;
const FILTERS = ['all', 'exceptions', 'paid', 'open', 'failed', 'refunds'] as const;

/** All orders with the payment-exception queue as a filter (payments.read). */
export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; q?: string; offset?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'payments.read')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const filter = (FILTERS as readonly string[]).includes(sp.filter ?? '') ? (sp.filter as (typeof FILTERS)[number]) : 'all';
  const q = (sp.q ?? '').slice(0, 120) || undefined;
  const offset = intParam(sp.offset, 0, 100000, 0);
  const res = await adminRead<{ total: number; items: OrderRow[] }>('admin_orders', {
    p_filter: filter,
    p_query: q ?? null,
    p_limit: LIMIT,
    p_offset: offset,
  });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const { total, items } = res.data;
  const f = filter === 'all' ? undefined : filter;

  return (
    <>
      <PageHeader title={t('admin.orders.title')} />
      <TabNav
        label={t('admin.orders.tabsLabel')}
        current={filter}
        tabs={FILTERS.map((x) => ({
          key: x,
          label: t(`admin.orders.filter.${x}`),
          href: `/orders${qs({ filter: x === 'all' ? undefined : x, q })}`,
        }))}
      />
      <form className="portal-filters portal-gap" action="/orders" method="get" role="search">
        {f ? <input type="hidden" name="filter" value={f} /> : null}
        <FilterText id="f-q" name="q" label={t('admin.orders.search')} value={q} placeholder={t('admin.orders.searchHint')} />
        <div className="portal-form__actions">
          <button type="submit" className="sm-btn sm-btn--primary sm-btn--sm">
            {t('admin.common.apply')}
          </button>
        </div>
      </form>
      {filter === 'exceptions' ? <p className="portal-muted portal-gap">{t('admin.orders.exceptionsHelp')}</p> : null}
      {items.length === 0 ? (
        <EmptyState icon="credit-card" title={t('admin.orders.emptyTitle')} body={t('admin.common.emptyFiltered')} />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.orders.col.order')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col">{t('admin.orders.col.exception')}</th>
                  <th scope="col" className="sm-num">{t('admin.orders.col.total')}</th>
                  <th scope="col" className="sm-num">{t('admin.orders.col.refunded')}</th>
                  <th scope="col">{t('admin.orders.col.created')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/orders/${o.id}`} className="sm-link">
                        {o.order_number}
                      </Link>
                      <div className="sm-table__sub">{o.company_name}</div>
                    </td>
                    <td>
                      <StatusBadge t={t} status={o.status} />
                      {o.paid_at ? <div className="sm-table__sub">{t(`admin.orders.fulfilment.${o.fulfilment_status}`)}</div> : null}
                    </td>
                    <td>
                      {o.exception_state !== 'none' ? (
                        <Badge tone="rejected">{t(`admin.orders.exception.${o.exception_state}`)}</Badge>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="sm-num">{paiseToRupees(o.total_paise)}</td>
                    <td className="sm-num">{o.refunded_paise ? paiseToRupees(o.refunded_paise) : '—'}</td>
                    <td>{fmtDateTime(o.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager t={t} total={total} offset={offset} limit={LIMIT} href={(o) => `/orders${qs({ filter: f, q, offset: o })}`} />
        </section>
      )}
    </>
  );
}
