import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid, paiseToRupees } from '@/lib/admin-ops';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  ActionButton,
  BackLink,
  CheckField,
  NotesSection,
  OpBanner,
  OpForm,
  ReasonField,
  StatusBadge,
  type Note,
} from '@/features/admin/console';
import type { OrderRow, RefundRow } from '@/features/admin/types';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { Badge, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Order' };
export const dynamic = 'force-dynamic';

interface Detail {
  order: OrderRow;
  items: { name: string; kind: string; quantity: number; unit_price_paise: number; line_total_paise: number }[];
  job: { id: string; title: string | null; status: string } | null;
  transactions: {
    id: string;
    provider: string;
    provider_order_id: string | null;
    provider_payment_id: string | null;
    status: string;
    amount_paise: number;
    method: string | null;
    signature_verified: boolean;
    error_code: string | null;
    error_reason: string | null;
    created_at: string;
  }[];
  events: { id: string; event_type: string; processing_status: string; error: string | null; received_at: string; amount: string | null; payment_id: string | null }[];
  refunds: RefundRow[];
  credits: { id: string; total: number; remaining: number; expires_at: string | null }[];
  refundable_paise: number;
  notes: Note[];
  can_refund: boolean;
}

/**
 * One order with its gateway record: transactions, webhook events, refunds and credits. Exceptions
 * are resolved here, and refunds are requested here (reviewed on /refunds). Nothing on this page
 * moves money by itself: a refund reaches the gateway only after a separate approval (D-114).
 */
export default async function OrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'payments.read')) notFound();
  const [{ id }, sp, t] = await Promise.all([params, searchParams, adminT()]);
  if (!isUuid(id)) notFound();
  const res = await adminRead<Detail | null>('admin_order', { p_order: id });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  if (!res.data) notFound();
  const d = res.data;
  const o = d.order;
  const back = `/orders/${id}`;
  const openRefund = d.refunds.some((r) => r.status === 'requested' || r.status === 'processing');
  const canRequestRefund = adminCan(ctx, 'refunds.request') && Boolean(o.paid_at) && d.refundable_paise >= 100 && !openRefund;
  const canRetry = Boolean(o.paid_at) && o.fulfilment_status !== 'fulfilled' && o.fulfilment_status !== 'not_required';

  return (
    <>
      <PageHeader title={t('admin.orders.orderTitle', { number: o.order_number })}>
        <StatusBadge t={t} status={o.status} />
      </PageHeader>
      <BackLink href="/orders" label={t('admin.orders.back')} />
      <OpBanner t={t} done={sp.done} error={sp.error} />
      {o.exception_state !== 'none' ? (
        <div className="sm-banner sm-banner--warning portal-gap" role="note">
          <div className="sm-banner__body">
            <strong>{t(`admin.orders.exception.${o.exception_state}`)}</strong> — {t(`admin.orders.exceptionHelp.${o.exception_state}`)}
          </div>
        </div>
      ) : null}

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="ord-summary">
          <h2 id="ord-summary" className="portal-h2">
            {t('admin.orders.summaryTitle')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('admin.orders.field.company')}</dt>
            <dd>
              <Link href={`/employers/${o.company_id}`} className="sm-link">
                {o.company_name}
              </Link>
            </dd>
            {d.job ? (
              <>
                <dt>{t('admin.jobs.col.job')}</dt>
                <dd>
                  <Link href={`/jobs/${d.job.id}`} className="sm-link">
                    {d.job.title || t('admin.jobs.untitled')}
                  </Link>{' '}
                  <StatusBadge t={t} status={d.job.status} />
                </dd>
              </>
            ) : null}
            <dt>{t('admin.orders.field.subtotal')}</dt>
            <dd>{paiseToRupees(o.subtotal_paise)}</dd>
            <dt>{t('admin.orders.field.tax')}</dt>
            <dd>{paiseToRupees(o.tax_paise)}</dd>
            <dt>{t('admin.orders.col.total')}</dt>
            <dd>
              <strong>{paiseToRupees(o.total_paise)}</strong> {o.currency}
            </dd>
            <dt>{t('admin.orders.col.refunded')}</dt>
            <dd>{paiseToRupees(o.refunded_paise)}</dd>
            <dt>{t('admin.orders.col.created')}</dt>
            <dd>{fmtDateTime(o.created_at)}</dd>
            <dt>{t('admin.orders.field.paid')}</dt>
            <dd>{fmtDateTime(o.paid_at)}</dd>
            <dt>{t('admin.orders.field.fulfilment')}</dt>
            <dd>
              {t(`admin.orders.fulfilment.${o.fulfilment_status}`)}
              {o.fulfilment_error ? <div className="sm-table__sub">{o.fulfilment_error}</div> : null}
            </dd>
            {o.exception_resolved_at ? (
              <>
                <dt>{t('admin.orders.field.exceptionResolved')}</dt>
                <dd>
                  {fmtDateTime(o.exception_resolved_at)}
                  {o.exception_note ? <div className="portal-prewrap">{o.exception_note}</div> : null}
                </dd>
              </>
            ) : null}
          </dl>
          {d.items.length ? (
            <ul className="portal-history portal-gap">
              {d.items.map((it, i) => (
                <li key={i}>
                  {it.name} × {it.quantity} — {paiseToRupees(it.line_total_paise)}
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <section className="shell-card portal-pad" aria-labelledby="ord-actions">
          <h2 id="ord-actions" className="portal-h2">
            {t('admin.orders.actionsTitle')}
          </h2>
          {d.can_refund && (o.exception_state !== 'none' || canRetry) ? (
            <OpForm op="order_exception" back={back} hidden={{ id }}>
              <ReasonField id="exc-note" label={t('admin.orders.exceptionNote')} helper={t('admin.orders.exceptionNoteHelp')} />
              <div className="portal-actions">
                {canRetry ? <ActionButton value="retry_fulfilment" label={t('admin.orders.retryFulfilment')} tone="primary" /> : null}
                {o.exception_state !== 'none' ? (
                  <ActionButton value="resolve" label={t('admin.orders.markResolved')} tone="success" />
                ) : null}
              </div>
            </OpForm>
          ) : (
            <p className="portal-muted">{t('admin.orders.noException')}</p>
          )}

          <h3 className="portal-h2 portal-gap">{t('admin.orders.refundTitle')}</h3>
          <p className="portal-muted">
            {t('admin.orders.refundable', { amount: paiseToRupees(d.refundable_paise) })} {t('admin.orders.refundRule')}
          </p>
          {canRequestRefund ? (
            <OpForm op="refund_request" back={back} hidden={{ id }}>
              <div className="sm-field">
                <label className="sm-field__label" htmlFor="rf-amount">
                  {t('admin.orders.refundAmount')}
                </label>
                <input
                  id="rf-amount"
                  name="amount"
                  className="sm-input sm-input--md"
                  inputMode="decimal"
                  required
                  pattern="^\d{1,7}(\.\d{1,2})?$"
                  defaultValue={String(d.refundable_paise / 100)}
                  aria-describedby="rf-amount-help"
                />
                <span id="rf-amount-help" className="sm-field__helper">
                  {t('admin.orders.refundAmountHelp', { amount: paiseToRupees(d.refundable_paise) })}
                </span>
              </div>
              <ReasonField id="rf-reason" label={t('admin.orders.refundReason')} helper={t('admin.orders.refundReasonHelp')} />
              <CheckField name="revoke_credits" label={t('admin.orders.revokeCredits')} />
              <div className="portal-form__actions">
                <button type="submit" className="sm-btn sm-btn--secondary sm-btn--sm">
                  {t('admin.orders.requestRefund')}
                </button>
              </div>
            </OpForm>
          ) : (
            <p className="portal-muted">
              {openRefund ? (
                <>
                  {t('admin.orders.refundOpen')}{' '}
                  <Link href="/refunds" className="sm-link">
                    {t('admin.nav.refunds')}
                  </Link>
                </>
              ) : (
                t('admin.orders.refundUnavailable')
              )}
            </p>
          )}
        </section>
      </div>

      <section className="shell-card portal-gap" aria-labelledby="ord-tx">
        <div className="sm-tablebar">
          <h2 id="ord-tx" className="sm-tablebar__title">
            {t('admin.orders.transactionsTitle')}
          </h2>
        </div>
        {d.transactions.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.orders.col.gateway')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col" className="sm-num">{t('admin.orders.col.amount')}</th>
                  <th scope="col">{t('admin.orders.col.signature')}</th>
                  <th scope="col">{t('admin.orders.col.created')}</th>
                </tr>
              </thead>
              <tbody>
                {d.transactions.map((x) => (
                  <tr key={x.id}>
                    <td>
                      {x.provider}
                      <div className="sm-table__sub">
                        {x.provider_order_id ?? '—'} · {x.provider_payment_id ?? '—'}
                        {x.method ? ` · ${x.method}` : ''}
                      </div>
                      {x.error_code ? (
                        <div className="sm-table__sub">
                          {x.error_code}: {x.error_reason}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <StatusBadge t={t} status={x.status} />
                    </td>
                    <td className="sm-num">{paiseToRupees(x.amount_paise)}</td>
                    <td>{x.signature_verified ? t('admin.orders.verified') : t('admin.orders.notVerified')}</td>
                    <td>{fmtDateTime(x.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-pad portal-muted">{t('admin.orders.noTransactions')}</p>
        )}
      </section>

      <section className="shell-card portal-gap" aria-labelledby="ord-events">
        <div className="sm-tablebar">
          <h2 id="ord-events" className="sm-tablebar__title">
            {t('admin.orders.eventsTitle')}
          </h2>
        </div>
        {d.events.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table sm-table--dense">
              <thead>
                <tr>
                  <th scope="col">{t('admin.orders.col.event')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col" className="sm-num">{t('admin.orders.col.amount')}</th>
                  <th scope="col">{t('admin.orders.col.received')}</th>
                </tr>
              </thead>
              <tbody>
                {d.events.map((e) => (
                  <tr key={e.id}>
                    <td>
                      {e.event_type}
                      {e.error ? <div className="sm-table__sub">{e.error}</div> : null}
                    </td>
                    <td>{e.processing_status}</td>
                    <td className="sm-num">{e.amount ? paiseToRupees(Number(e.amount)) : '—'}</td>
                    <td>{fmtDateTime(e.received_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-pad portal-muted">{t('admin.orders.noEvents')}</p>
        )}
      </section>

      <div className="portal-grid-2">
        <section className="shell-card portal-pad portal-gap" aria-labelledby="ord-refunds">
          <h2 id="ord-refunds" className="portal-h2">
            {t('admin.orders.refundsTitle')}
          </h2>
          {d.refunds.length ? (
            <ul className="portal-history">
              {d.refunds.map((r) => (
                <li key={r.id}>
                  <span className="portal-history__when">
                    {fmtDateTime(r.created_at)} · {r.requested_by_name ?? '—'}
                  </span>
                  <p>
                    <strong>{paiseToRupees(r.amount_paise)}</strong> <StatusBadge t={t} status={r.status} />{' '}
                    {r.revoke_credits ? <Badge tone="pending">{t('admin.refunds.revokes')}</Badge> : null}
                  </p>
                  <p className="portal-prewrap">{r.reason}</p>
                  {r.error ? <p className="sm-table__sub">{r.error}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="portal-muted">{t('admin.orders.noRefunds')}</p>
          )}
        </section>
        <section className="shell-card portal-pad portal-gap" aria-labelledby="ord-credits">
          <h2 id="ord-credits" className="portal-h2">
            {t('admin.orders.creditsTitle')}
          </h2>
          {d.credits.length ? (
            <ul className="portal-history">
              {d.credits.map((c) => (
                <li key={c.id}>
                  {t('admin.orders.creditsLine', { remaining: c.remaining, total: c.total })}
                  {c.expires_at ? ` · ${t('admin.orders.creditsExpire', { at: fmtDate(c.expires_at) })}` : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p className="portal-muted">{t('admin.orders.noCredits')}</p>
          )}
        </section>
      </div>

      <NotesSection t={t} notes={d.notes} targetType="order" targetId={id} back={back} />
    </>
  );
}
