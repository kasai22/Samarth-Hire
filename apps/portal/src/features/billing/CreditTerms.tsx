import { getTranslator } from '@/i18n/server';
import { fmtDate } from '@/lib/format';
import type { CreditTerms as Terms } from '@/server/billing';

/** Posting-credit conditions (D-100), shown before checkout and on the billing page. */
export async function CreditTerms({ terms, headingId }: { terms: Terms; headingId: string }) {
  const t = await getTranslator();
  const days = [...terms.reminder_days].sort((a, b) => b - a).join(' / ');
  return (
    <section className="portal-terms" aria-labelledby={headingId}>
      <h3 id={headingId} className="portal-h3">
        {t('billing.terms.title')}
      </h3>
      <ul className="portal-steps">
        {terms.expiry_enforced ? (
          <li>
            {t('billing.terms.expiry', { months: terms.expiry_months })}
            {terms.lot_expires_at_if_bought_now
              ? ` ${t('billing.terms.expiryIfToday', { date: fmtDate(terms.lot_expires_at_if_bought_now) })}`
              : null}
          </li>
        ) : (
          <li>{t('billing.terms.noExpiry')}</li>
        )}
        {terms.expiry_enforced ? <li>{t('billing.terms.reminders', { days })}</li> : null}
        <li>{terms.transfer_allowed ? t('billing.terms.shared') : t('billing.terms.noTransfer')}</li>
        <li>{terms.automatic_refund ? t('billing.terms.shared') : t('billing.terms.noRefund')}</li>
      </ul>
    </section>
  );
}
