import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { paiseToRupees } from '@/lib/admin-ops';
import { fmtDateTime } from '@/lib/format';
import { ActionButton, OpBanner, OpForm, qs, ReasonField, StatusBadge, TabNav } from '@/features/admin/console';
import type { RefundRow } from '@/features/admin/types';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { Badge, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Refunds' };
export const dynamic = 'force-dynamic';

const FILTERS = ['open', 'closed', 'all'] as const;

type Row = RefundRow & { order_number: string; company_name: string; order_total_paise: number };

/**
 * Refund queue (payments.read; decisions need payments.refund at aal2). Approval sends the refund to
 * the gateway; the order is marked refunded only when the gateway confirms. Never automatic (D-114).
 */
export default async function RefundsPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'payments.read')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const filter = (FILTERS as readonly string[]).includes(sp.filter ?? '') ? (sp.filter as (typeof FILTERS)[number]) : 'open';
  const res = await adminRead<Row[]>('admin_refunds', { p_filter: filter });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const items = res.data;
  const canDecide = adminCan(ctx, 'payments.refund');
  const back = '/refunds';

  return (
    <>
      <PageHeader title={t('admin.refunds.title')} />
      <p className="portal-muted portal-gap">{t('admin.refunds.rule')}</p>
      <OpBanner t={t} done={sp.done} error={sp.error} />
      <TabNav
        label={t('admin.refunds.tabsLabel')}
        current={filter}
        tabs={FILTERS.map((x) => ({
          key: x,
          label: t(`admin.refunds.filter.${x}`),
          href: `/refunds${qs({ filter: x === 'open' ? undefined : x })}`,
        }))}
      />
      {items.length === 0 ? (
        <EmptyState icon="rupee" title={t('admin.refunds.emptyTitle')} body={t(`admin.refunds.empty.${filter}`)} />
      ) : (
        <ul className="sm-col portal-gap">
          {items.map((r) => (
            <li key={r.id} className="shell-card portal-pad">
              <div className="portal-spread">
                <div>
                  <p>
                    <strong>{paiseToRupees(r.amount_paise)}</strong> {t('admin.refunds.of', { total: paiseToRupees(r.order_total_paise) })}{' '}
                    <StatusBadge t={t} status={r.status} />{' '}
                    {r.revoke_credits ? <Badge tone="pending">{t('admin.refunds.revokes')}</Badge> : null}
                  </p>
                  <p className="sm-table__sub">
                    <Link href={`/orders/${r.order_id}`} className="sm-link">
                      {r.order_number}
                    </Link>{' '}
                    · {r.company_name} · {t('admin.refunds.requestedBy', { name: r.requested_by_name ?? '—', at: fmtDateTime(r.created_at) })}
                  </p>
                </div>
              </div>
              <p className="portal-prewrap">{r.reason}</p>
              {r.reviewed_at ? (
                <p className="sm-table__sub">
                  {t('admin.refunds.reviewedBy', { name: r.reviewed_by_name ?? '—', at: fmtDateTime(r.reviewed_at) })}
                  {r.review_note ? ` — ${r.review_note}` : ''}
                </p>
              ) : null}
              {r.provider_refund_id ? (
                <p className="sm-table__sub">{t('admin.refunds.gatewayId', { id: r.provider_refund_id })}</p>
              ) : null}
              {r.error ? (
                <p className="sm-banner sm-banner--danger" role="note">
                  <span className="sm-banner__body">{r.error}</span>
                </p>
              ) : null}
              {canDecide && r.status === 'requested' ? (
                <OpForm op="refund_review" back={back} hidden={{ id: r.id }}>
                  <ReasonField id={`rv-${r.id}`} label={t('admin.refunds.decisionNote')} helper={t('admin.refunds.approveHelp')} rows={2} />
                  <div className="portal-actions">
                    <ActionButton value="approve" label={t('admin.refunds.approve')} tone="primary" />
                    <ActionButton value="reject" label={t('admin.refunds.reject')} tone="destructive" />
                  </div>
                </OpForm>
              ) : null}
              {canDecide && r.status === 'failed' ? (
                <OpForm op="refund_retry" back={back} hidden={{ id: r.id }}>
                  <ReasonField id={`rt-${r.id}`} label={t('admin.refunds.retryNote')} rows={2} />
                  <div className="portal-actions">
                    <ActionButton value="retry" label={t('admin.refunds.retry')} tone="primary" />
                  </div>
                </OpForm>
              ) : null}
              {r.status === 'processing' ? <p className="portal-muted">{t('admin.refunds.processingHelp')}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
