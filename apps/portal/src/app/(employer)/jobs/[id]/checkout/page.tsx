import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { getLocale, getTranslator } from '@/i18n/server';
import { fmtDate } from '@/lib/format';
import { publishChecklist } from '@/lib/job-form';
import { startJobCheckout } from '@/features/billing/actions';
import { JobCheckoutForm } from '@/features/billing/BillingForms';
import { CreditTerms } from '@/features/billing/CreditTerms';
import { getCheckoutOptions, toCheckoutPackage } from '@/server/billing';
import { requireCompany } from '@/server/employer';
import { AccessDenied, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Publish job' };

/** Choose how to publish (or feature) a job. Payment happens on the order page; publishing after a verified webhook. */
export default async function JobCheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ feature?: string }>;
}) {
  await requireCompany();
  const [{ id }, sp, t, locale] = await Promise.all([params, searchParams, getTranslator(), getLocale()]);
  const options = await getCheckoutOptions(id);
  if (!options) notFound();
  const { job, can } = options;
  if (options.open_order) redirect(`/billing/orders/${options.open_order.id}`);
  if (!can.manage || !(can.publish || can.purchase)) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const mode = sp.feature === '1' || job.status === 'active' || job.status === 'paused' ? 'feature' : 'publish';
  // D-103: closed or expired jobs are re-posted by duplicating them into a new draft.
  const publishable = job.status === 'draft';
  const checklist = publishChecklist(options.publish_errors);
  const packages = options.packages.map((p) => toCheckoutPackage(p, locale));
  const nextExpiry = options.credit_lots.find((l) => l.expires_at)?.expires_at ?? null;

  let blocked: string | null = null;
  if (mode === 'publish' && (job.status === 'closed' || job.status === 'expired')) {
    blocked = t('billing.errors.repostRequiresDuplicate');
  } else if (mode === 'publish' && !publishable) blocked = t('billing.errors.invalidState');
  else if (mode === 'publish' && checklist.length) blocked = t('billing.errors.notReady');
  else if (mode === 'feature' && job.status !== 'active') blocked = t('billing.errors.featuredNeedsActive');
  else if (mode === 'feature' && !can.purchase) blocked = t('billing.checkout.askOwner');
  else if (mode === 'feature' && job.featured_until && new Date(job.featured_until) > new Date()) {
    blocked = t('billing.errors.alreadyFeatured');
  }

  return (
    <>
      <PageHeader title={mode === 'feature' ? t('billing.checkout.featureTitle') : t('billing.checkout.title')}>
        <Link href={`/jobs/${job.id}`} className="sm-btn sm-btn--ghost">
          {t('employer.jobs.backToJob')}
        </Link>
      </PageHeader>
      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="checkout-job">
          <h2 id="checkout-job" className="portal-h2">
            {job.title || t('employer.jobs.untitled')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('employer.jobs.col.status')}</dt>
            <dd>{t(`employer.jobs.status.${job.status}`)}</dd>
            <dt>{t('employer.jobs.form.deadline')}</dt>
            <dd>{job.application_deadline ? fmtDate(job.application_deadline) : '—'}</dd>
            {job.expires_at && mode === 'feature' ? (
              <>
                <dt>{t('employer.jobs.col.expires')}</dt>
                <dd>{fmtDate(job.expires_at)}</dd>
              </>
            ) : null}
          </dl>
          <p className="portal-muted">{t('billing.checkout.listingRule')}</p>
          {checklist.length && mode === 'publish' ? (
            <>
              <p>{t('employer.jobs.publishMissing')}</p>
              <ul className="portal-steps">
                {checklist.map((c) => (
                  <li key={c.field}>
                    {c.label === 'other' ? t('employer.jobs.otherField') : t(`employer.jobs.form.${c.label}`)}
                  </li>
                ))}
              </ul>
              <Link href={`/jobs/${job.id}/edit`} className="sm-btn sm-btn--secondary sm-btn--sm">
                {t('employer.jobs.actions.edit')}
              </Link>
            </>
          ) : null}
        </section>
        <section className="shell-card portal-pad" aria-labelledby="checkout-plan">
          <h2 id="checkout-plan" className="portal-h2">
            {t('billing.checkout.planTitle')}
          </h2>
          {blocked ? (
            <p className="portal-muted" role="note">
              {blocked}
            </p>
          ) : (
            <JobCheckoutForm
              action={startJobCheckout}
              jobId={job.id}
              mode={mode}
              packages={packages}
              credits={can.publish ? options.credits_remaining : 0}
              creditsExpireOn={nextExpiry ? fmtDate(nextExpiry) : null}
              canPurchase={can.purchase}
              idempotencyKey={randomUUID()}
            />
          )}
          {mode === 'publish' && !blocked ? (
            <CreditTerms terms={options.credit_terms} headingId="checkout-terms" />
          ) : null}
        </section>
      </div>
    </>
  );
}
