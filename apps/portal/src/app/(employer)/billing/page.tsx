import { Fragment } from 'react';
import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import type { Metadata } from 'next';
import { formatInr } from '@samarth/shared';
import { getLocale, getTranslator } from '@/i18n/server';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import { ORDER_STATUS_BADGE } from '@/lib/payments';
import { buyBundle } from '@/features/billing/actions';
import { BuyBundleForm } from '@/features/billing/BillingForms';
import { CreditTerms } from '@/features/billing/CreditTerms';
import { getBilling, toCheckoutPackage } from '@/server/billing';
import { can, requireCompany } from '@/server/employer';
import { AccessDenied, Badge, ComingSoonCard, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Billing' };

/** Billing: posting credits (purchased, used, remaining), credit history, orders and receipts, price list. */
export default async function BillingPage() {
  const ctx = await requireCompany();
  const [t, locale] = await Promise.all([getTranslator(), getLocale()]);
  if (!can(ctx, 'billing.view')) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const billing = await getBilling();
  if (!billing) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  const packages = billing.packages.filter((p) => p.kind !== 'candidate_database' && p.is_purchasable);
  const bundle = packages.find((p) => p.kind === 'bundle');
  const cdb = billing.packages.find((p) => p.kind === 'candidate_database');
  const name = (p: (typeof packages)[number]) => (locale === 'te' && p.name_te ? p.name_te : p.name_en);
  const desc = (p: (typeof packages)[number]) => (locale === 'te' && p.description_te ? p.description_te : p.description_en);

  return (
    <>
      <PageHeader title={t('billing.title')} />
      <section className="portal-stats portal-gap" aria-label={t('billing.credits.title')}>
        <div className="sm-stat">
          <p className="sm-stat__label">{t('billing.credits.purchased')}</p>
          <p className="sm-stat__value">{fmtNumber(billing.credits.purchased)}</p>
        </div>
        <div className="sm-stat">
          <p className="sm-stat__label">{t('billing.credits.used')}</p>
          <p className="sm-stat__value">{fmtNumber(billing.credits.used)}</p>
        </div>
        <div className="sm-stat">
          <p className="sm-stat__label">{t('billing.credits.remaining')}</p>
          <p className="sm-stat__value">{fmtNumber(billing.credits.remaining)}</p>
        </div>
        {billing.credits.expired > 0 ? (
          <div className="sm-stat">
            <p className="sm-stat__label">{t('billing.credits.expired')}</p>
            <p className="sm-stat__value">{fmtNumber(billing.credits.expired)}</p>
          </div>
        ) : null}
      </section>
      <p className="portal-muted portal-gap">
        {billing.credits.expiry_enforced ? t('billing.credits.expiryOn') : t('billing.credits.sharedNote')}
      </p>

      {billing.lots.length ? (
        <section className="shell-card portal-gap" aria-labelledby="lots-title">
          <div className="sm-tablebar">
            <h2 id="lots-title" className="sm-tablebar__title">
              {t('billing.lots.title')}
            </h2>
          </div>
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('billing.col.order')}</th>
                  <th scope="col">{t('billing.lots.bought')}</th>
                  <th scope="col">{t('billing.lots.left')}</th>
                  <th scope="col">{t('billing.lots.expires')}</th>
                </tr>
              </thead>
              <tbody>
                {billing.lots.map((l) => (
                  <tr key={l.id}>
                    <td>{l.order_number ?? '—'}</td>
                    <td>{fmtDate(l.bought_at)}</td>
                    <td>{t('billing.lots.leftOf', { remaining: l.remaining, total: l.total })}</td>
                    <td>
                      {l.expires_at ? fmtDate(l.expires_at) : t('billing.lots.noExpiry')}
                      {l.expired ? <div className="sm-table__sub">{t('billing.lots.expired')}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="prices-title">
          <h2 id="prices-title" className="portal-h2">
            {t('billing.prices.title')}
          </h2>
          <dl className="portal-dl">
            {packages.map((p) => (
              <Fragment key={p.code}>
                <dt>{name(p)}</dt>
                <dd>
                  {formatInr(Number(p.price_paise))} {t('billing.plusGst')}
                  {desc(p) ? <div className="sm-table__sub">{desc(p)}</div> : null}
                </dd>
              </Fragment>
            ))}
          </dl>
          <p className="portal-muted">{t('billing.prices.gstNote')}</p>
          <CreditTerms terms={billing.credit_terms} headingId="billing-terms" />
          {bundle && billing.can.purchase ? (
            <div className="portal-gap">
              <BuyBundleForm action={buyBundle} pkg={toCheckoutPackage(bundle, locale)} idempotencyKey={randomUUID()} />
            </div>
          ) : null}
        </section>
        {cdb ? (
          <ComingSoonCard
            title={t('employer.candidateDatabase.soonTitle')}
            body={t('employer.candidateDatabase.soonBody')}
            badge={t('employer.nav.soon')}
          />
        ) : null}
      </div>

      <section className="shell-card portal-gap" aria-labelledby="orders-title">
        <div className="sm-tablebar">
          <h2 id="orders-title" className="sm-tablebar__title">
            {t('billing.orders.title')}
          </h2>
        </div>
        {billing.orders.length === 0 ? (
          <p className="portal-pad portal-muted">{t('billing.orders.empty')}</p>
        ) : (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('billing.col.order')}</th>
                  <th scope="col">{t('billing.col.for')}</th>
                  <th scope="col">{t('billing.col.status')}</th>
                  <th scope="col">{t('billing.col.amount')}</th>
                  <th scope="col">{t('billing.col.date')}</th>
                  <th scope="col">{t('billing.col.receipt')}</th>
                </tr>
              </thead>
              <tbody>
                {billing.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/billing/orders/${o.id}`} className="sm-link">
                        {o.order_number}
                      </Link>
                    </td>
                    <td>
                      {o.job_title ?? (o.kinds.includes('bundle') ? t('billing.orders.bundle') : '—')}
                    </td>
                    <td>
                      <Badge tone={ORDER_STATUS_BADGE[o.status]}>{t(`billing.orderStatus.${o.status}`)}</Badge>
                      {o.exception_state !== 'none' ? <div className="sm-table__sub">{t('billing.orders.underReview')}</div> : null}
                    </td>
                    <td>{formatInr(Number(o.total_paise))}</td>
                    <td>{fmtDate(o.paid_at ?? o.created_at)}</td>
                    <td>
                      {o.status === 'paid' ? (
                        <Link href={`/billing/receipts/${o.id}`} className="sm-link">
                          {t('billing.receipt.view')}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="shell-card portal-gap" aria-labelledby="ledger-title">
        <div className="sm-tablebar">
          <h2 id="ledger-title" className="sm-tablebar__title">
            {t('billing.ledger.title')}
          </h2>
        </div>
        {billing.ledger.length === 0 ? (
          <p className="portal-pad portal-muted">{t('billing.ledger.empty')}</p>
        ) : (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('billing.col.date')}</th>
                  <th scope="col">{t('billing.ledger.change')}</th>
                  <th scope="col">{t('billing.ledger.detail')}</th>
                  <th scope="col">{t('billing.ledger.balance')}</th>
                </tr>
              </thead>
              <tbody>
                {billing.ledger.map((l, i) => (
                  <tr key={i}>
                    <td>{fmtDateTime(l.at)}</td>
                    <td>{l.delta > 0 ? `+${l.delta}` : l.delta}</td>
                    <td>
                      {t(`billing.ledger.reason.${l.reason}`)}
                      {l.job_id ? (
                        <>
                          {' · '}
                          <Link href={`/jobs/${l.job_id}`} className="sm-link">
                            {l.job_title || t('employer.jobs.untitled')}
                          </Link>
                        </>
                      ) : null}
                      {l.order_number ? <div className="sm-table__sub">{l.order_number}</div> : null}
                      {l.actor ? <div className="sm-table__sub">{l.actor}</div> : null}
                    </td>
                    <td>{l.balance_after ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
