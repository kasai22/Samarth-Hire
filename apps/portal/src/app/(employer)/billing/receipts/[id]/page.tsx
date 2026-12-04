import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { formatInr } from '@samarth/shared';
import { getLocale, getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { getOrder } from '@/server/billing';
import { requireCompany } from '@/server/employer';
import { PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Payment receipt' };

/**
 * Payment receipt for a paid order. Deliberately not a GST tax invoice (D-07): no invoice number
 * series, no supplier GSTIN/HSN/SAC claims, and it says so.
 */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCompany();
  const [{ id }, t, locale] = await Promise.all([params, getTranslator(), getLocale()]);
  const detail = await getOrder(id);
  if (!detail || detail.order.status !== 'paid') notFound();
  const { order, payment, company } = detail;

  return (
    <article className="portal-receipt">
      <PageHeader title={t('billing.receipt.title')}>
        <span className="portal-actions portal-noprint">
          <Link href={`/billing/orders/${order.id}`} className="sm-btn sm-btn--ghost">
            {t('billing.receipt.back')}
          </Link>
        </span>
      </PageHeader>
      <div className="sm-banner sm-banner--info portal-gap" role="note">
        <div className="sm-banner__body">{t('billing.receipt.notInvoice')}</div>
      </div>
      <section className="shell-card portal-pad">
        <div className="portal-grid-2">
          <dl className="portal-dl">
            <dt>{t('billing.receipt.number')}</dt>
            <dd>{order.order_number}</dd>
            <dt>{t('billing.receipt.paidOn')}</dt>
            <dd>{order.paid_at ? fmtDateTime(order.paid_at) : '—'}</dd>
            <dt>{t('billing.receipt.method')}</dt>
            <dd>{payment?.method ?? '—'}</dd>
            <dt>{t('billing.receipt.reference')}</dt>
            <dd>{payment?.payment_ref ?? '—'}</dd>
          </dl>
          <dl className="portal-dl">
            <dt>{t('billing.receipt.billedTo')}</dt>
            <dd>
              {company.legal_name ?? company.name}
              <div className="sm-table__sub">
                {[company.address_line, company.locality, company.pincode].filter(Boolean).join(', ')}
              </div>
            </dd>
            {company.gstin ? (
              <>
                <dt>{t('billing.receipt.customerGstin')}</dt>
                <dd>{company.gstin}</dd>
              </>
            ) : null}
            <dt>{t('billing.receipt.from')}</dt>
            <dd>Samarth</dd>
          </dl>
        </div>
        <div className="sm-tablewrap portal-gap">
          <table className="sm-table">
            <thead>
              <tr>
                <th scope="col">{t('billing.col.item')}</th>
                <th scope="col">{t('billing.col.qty')}</th>
                <th scope="col">{t('billing.col.unit')}</th>
                <th scope="col">{t('billing.col.amount')}</th>
              </tr>
            </thead>
            <tbody>
              {detail.items.map((i) => (
                <tr key={i.code}>
                  <td>{locale === 'te' && i.name_te ? i.name_te : i.name_en}</td>
                  <td>{i.quantity}</td>
                  <td>{formatInr(Number(i.unit_price_paise))}</td>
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
            <strong>{t('billing.receipt.totalPaid')}</strong>
          </dt>
          <dd>
            <strong>{formatInr(Number(order.total_paise))}</strong>
          </dd>
        </dl>
        <p className="portal-muted portal-gap">{t('billing.receipt.footer')}</p>
      </section>
    </article>
  );
}
