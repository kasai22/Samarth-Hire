import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { formatInr } from '@samarth/shared';
import { getLocale, getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { ORDER_STATUS_BADGE } from '@/lib/payments';
import { cancelOrder, confirmRazorpayPayment, payWithFakeProvider } from '@/features/billing/actions';
import { ConfirmationPoller, OrderButton, RazorpayPayButton } from '@/features/billing/BillingForms';
import { adapters } from '@/server/adapters';
import { getOrder } from '@/server/billing';
import { requireCompany } from '@/server/employer';
import { openCheckout } from '@/server/payments';
import { Badge, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Order' };

/** An order: summary, payment (fake provider or Razorpay TEST), confirmation status and receipt link. */
export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCompany();
  const [{ id }, t, locale] = await Promise.all([params, getTranslator(), getLocale()]);
  const detail = await getOrder(id);
  if (!detail) notFound();
  const { order, payment, job } = detail;
  const provider = adapters().payments.name;
  const awaiting = payment?.status === 'authorized' && (order.status === 'pending' || order.status === 'created');
  const session = detail.can.pay && !awaiting && provider === 'razorpay' ? await openCheckout(order.id) : null;
  const itemName = (i: (typeof detail.items)[number]) => (locale === 'te' && i.name_te ? i.name_te : i.name_en);

  return (
    <>
      <PageHeader title={t('billing.order.title', { number: order.order_number })}>
        <Badge tone={ORDER_STATUS_BADGE[order.status]}>{t(`billing.orderStatus.${order.status}`)}</Badge>
      </PageHeader>
      <p className="portal-gap">
        <Link href="/billing" className="sm-link">
          {t('billing.backToBilling')}
        </Link>
      </p>

      {order.status === 'paid' && order.fulfilment_status === 'fulfilled' ? (
        <div className="sm-banner sm-banner--success portal-gap" role="status">
          <div className="sm-banner__body">
            {job?.status === 'active' ? t('billing.order.paidPublished') : t('billing.order.paid')}
          </div>
        </div>
      ) : null}
      {order.exception_state !== 'none' ? (
        <div className="sm-banner sm-banner--warning portal-gap" role="note">
          <div className="sm-banner__body">{t('billing.order.review')}</div>
        </div>
      ) : null}
      {payment?.status === 'failed' && detail.can.pay ? (
        <div className="sm-banner sm-banner--danger portal-gap" role="alert">
          <div className="sm-banner__body">{t('billing.order.failed')}</div>
        </div>
      ) : null}

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="order-summary">
          <h2 id="order-summary" className="portal-h2">
            {t('billing.order.summary')}
          </h2>
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('billing.col.item')}</th>
                  <th scope="col">{t('billing.col.qty')}</th>
                  <th scope="col">{t('billing.col.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {detail.items.map((i) => (
                  <tr key={i.code}>
                    <td>{itemName(i)}</td>
                    <td>{i.quantity}</td>
                    <td>{formatInr(Number(i.line_total_paise))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="portal-dl portal-totals">
            <dt>{t('billing.subtotal')}</dt>
            <dd>{formatInr(Number(order.subtotal_paise))}</dd>
            <dt>{t('billing.gst', { rate: order.tax_rate_bps / 100 })}</dt>
            <dd>{formatInr(Number(order.tax_paise))}</dd>
            <dt>
              <strong>{t('billing.total')}</strong>
            </dt>
            <dd>
              <strong>{formatInr(Number(order.total_paise))}</strong>
            </dd>
          </dl>
          <dl className="portal-dl portal-gap">
            {job ? (
              <>
                <dt>{t('billing.order.job')}</dt>
                <dd>
                  <Link href={`/jobs/${job.id}`} className="sm-link">
                    {job.title || t('employer.jobs.untitled')}
                  </Link>{' '}
                  · {t(`employer.jobs.status.${job.status}`)}
                </dd>
              </>
            ) : null}
            {detail.credits ? (
              <>
                <dt>{t('billing.order.credits')}</dt>
                <dd>{t('billing.order.creditsLeft', { remaining: detail.credits.remaining, total: detail.credits.total })}</dd>
              </>
            ) : null}
            <dt>{t('billing.order.placed')}</dt>
            <dd>
              {fmtDateTime(order.created_at)}
              {order.created_by_name ? ` · ${order.created_by_name}` : ''}
            </dd>
            {order.paid_at ? (
              <>
                <dt>{t('billing.order.paidAt')}</dt>
                <dd>{fmtDateTime(order.paid_at)}</dd>
              </>
            ) : null}
          </dl>
        </section>

        <section className="shell-card portal-pad" aria-labelledby="order-payment">
          <h2 id="order-payment" className="portal-h2">
            {t('billing.order.payment')}
          </h2>
          {order.status === 'paid' ? (
            <>
              <p>
                {t('billing.order.paidVia', {
                  method: payment?.method ?? '—',
                  ref: payment?.payment_ref ?? '—',
                })}
              </p>
              <Link href={`/billing/receipts/${order.id}`} className="sm-btn sm-btn--primary">
                {t('billing.receipt.view')}
              </Link>
            </>
          ) : awaiting ? (
            <>
              <ConfirmationPoller />
              {provider === 'fake' ? (
                <OrderButton
                  action={payWithFakeProvider}
                  orderId={order.id}
                  mode="deliver"
                  label={t('billing.fake.deliver')}
                />
              ) : null}
            </>
          ) : detail.can.pay ? (
            <>
              <p className="portal-muted">
                {t('billing.order.payBefore', { time: order.expires_at ? fmtDateTime(order.expires_at) : '—' })}
              </p>
              {provider === 'fake' ? (
                <div className="sm-col portal-gap-sm">
                  <p className="portal-muted">{t('billing.fake.intro')}</p>
                  <div className="portal-actions">
                    <OrderButton action={payWithFakeProvider} orderId={order.id} mode="success" label={t('billing.fake.success')} variant="primary" />
                    <OrderButton action={payWithFakeProvider} orderId={order.id} mode="success_delayed" label={t('billing.fake.delayed')} />
                    <OrderButton action={payWithFakeProvider} orderId={order.id} mode="fail" label={t('billing.fake.fail')} />
                    <OrderButton action={payWithFakeProvider} orderId={order.id} mode="wrong_amount" label={t('billing.fake.wrongAmount')} />
                  </div>
                </div>
              ) : session?.ok && session.keyId ? (
                <RazorpayPayButton
                  orderId={order.id}
                  keyId={session.keyId}
                  providerOrderId={session.providerOrderId}
                  amountPaise={session.amountPaise}
                  companyName={detail.company.name}
                  confirm={confirmRazorpayPayment}
                />
              ) : (
                <p className="portal-muted" role="alert">
                  {t('billing.errors.provider')}
                </p>
              )}
              <p className="portal-muted">{t('billing.order.publishAfterConfirm')}</p>
            </>
          ) : (
            <p className="portal-muted">{t(`billing.order.state.${order.status === 'created' || order.status === 'pending' ? 'expiredWindow' : 'closed'}`)}</p>
          )}
          {detail.can.cancel && !awaiting ? (
            <div className="portal-gap">
              <OrderButton action={cancelOrder} orderId={order.id} label={t('billing.order.cancel')} variant="ghost" />
            </div>
          ) : null}
        </section>
      </div>
    </>
  );
}
