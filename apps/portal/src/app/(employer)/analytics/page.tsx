import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslator } from '@/i18n/server';
import { fmtDate, fmtNumber, paiseToRupees } from '@/lib/format';
import { barPercents, durationParts, monthLabel, rate, type Metric } from '@/lib/insights';
import { ANALYTICS_PERIODS, getAnalytics } from '@/server/insights';
import { can, getEmployerContext } from '@/server/employer';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Analytics' };
export const dynamic = 'force-dynamic';

type Tx = (key: string, values?: Record<string, string | number>) => string;

/**
 * Hiring analytics (E7, Owner and HR Admin): views, applications, time to first application, the
 * hiring funnel, posting activity and spending. "Not available" (not tracked, or not visible to the
 * role) is shown as such and never as 0.
 */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const ctx = await getEmployerContext();
  if (!can(ctx, 'analytics.view')) notFound();
  const [t, sp] = await Promise.all([getTranslator(), searchParams]);
  const tx = t as unknown as Tx;
  const days = (ANALYTICS_PERIODS as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : 90;
  const a = await getAnalytics(days);
  if (!a) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;

  const metric = (m: Metric) =>
    m.kind === 'value' ? `${m.value}%` : m.kind === 'empty' ? t('employer.analytics.noData') : t('employer.analytics.unavailable');
  const duration = (h: number | null | undefined) => {
    if (h === null || h === undefined) return t('employer.analytics.noData');
    const d = durationParts(h);
    return tx(`employer.analytics.duration.${d.unit}`, { value: d.value });
  };
  const f = a.funnel;
  const stages = f
    ? ([
        ['applied', f.applied],
        ['shortlisted', f.shortlisted],
        ['contacted', f.contacted],
        ['interviewed', f.interviewed],
        ['selected', f.selected],
      ] as const)
    : [];
  const stageBars = barPercents(stages.map(([, v]) => v));
  const postBars = barPercents(a.posting.map((p) => p.published));
  const anyPartial = a.jobs.some((j) => j.views_partial);

  return (
    <>
      <PageHeader title={t('employer.analytics.title')} />
      <nav className="sm-tabs portal-gap" aria-label={t('employer.analytics.period')}>
        {ANALYTICS_PERIODS.map((p) => (
          <Link
            key={p}
            href={`/analytics?days=${p}`}
            className="sm-tab"
            aria-selected={p === days}
            aria-current={p === days ? 'page' : undefined}
          >
            {t('employer.analytics.lastDays', { days: p })}
          </Link>
        ))}
      </nav>
      <p className="portal-muted portal-gap">
        {t('employer.analytics.scope', { from: fmtDate(a.from) })}{' '}
        {a.views_since ? t('employer.analytics.viewsSince', { at: fmtDate(a.views_since) }) : t('employer.analytics.viewsNotTracked')}
      </p>

      {a.jobs.length === 0 ? (
        <EmptyState icon="bar-chart" title={t('employer.analytics.emptyTitle')} body={t('employer.analytics.emptyBody')} />
      ) : (
        <>
          <section aria-labelledby="an-rates" className="portal-gap">
            <h2 id="an-rates" className="portal-h2">
              {t('employer.analytics.ratesTitle')}
            </h2>
            <div className="portal-stats">
              <div className="sm-stat">
                <p className="sm-stat__label">{t('employer.analytics.applications')}</p>
                <p className="sm-stat__value">{f ? fmtNumber(f.applied) : t('employer.analytics.unavailable')}</p>
              </div>
              <div className="sm-stat">
                <p className="sm-stat__label">{t('employer.analytics.shortlistRate')}</p>
                <p className="sm-stat__value">{metric(rate(f?.shortlisted, f?.applied))}</p>
              </div>
              <div className="sm-stat">
                <p className="sm-stat__label">{t('employer.analytics.interviewRate')}</p>
                <p className="sm-stat__value">{metric(rate(f?.interviewed, f?.applied))}</p>
              </div>
              <div className="sm-stat">
                <p className="sm-stat__label">{t('employer.analytics.selectionRate')}</p>
                <p className="sm-stat__value">{metric(rate(f?.selected, f?.applied))}</p>
              </div>
              <div className="sm-stat">
                <p className="sm-stat__label">{t('employer.analytics.firstApplication')}</p>
                <p className="sm-stat__value">{duration(a.time_to_first_application?.median_hours)}</p>
              </div>
              <div className="sm-stat">
                <p className="sm-stat__label">{t('employer.analytics.viewToApply')}</p>
                <p className="sm-stat__value">{metric(rate(f?.applied, f?.views))}</p>
              </div>
            </div>
            <p className="portal-muted">{t('employer.analytics.ratesHelp')}</p>
          </section>

          <div className="portal-grid-2">
            <section className="shell-card portal-pad portal-gap" aria-labelledby="an-funnel">
              <h2 id="an-funnel" className="portal-h2">
                {t('employer.analytics.funnelTitle')}
              </h2>
              {f ? (
                <ul className="portal-hbars">
                  {stages.map(([key, value], i) => (
                    <li
                      key={key}
                      className="portal-hbar"
                      title={`${tx(`employer.analytics.stage.${key}`)}: ${fmtNumber(value ?? 0)} (${metric(rate(value, f.applied))})`}
                    >
                      <span className="portal-hbar__label">{tx(`employer.analytics.stage.${key}`)}</span>
                      <span className="portal-hbar__track" aria-hidden="true">
                        <span className="portal-hbar__fill" style={{ width: `${stageBars[i]}%` }} />
                      </span>
                      <span className="portal-hbar__value">{fmtNumber(value ?? 0)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="portal-muted">{t('employer.analytics.unavailable')}</p>
              )}
              <p className="portal-muted portal-gap">{t('employer.analytics.funnelHelp')}</p>
            </section>

            <section className="shell-card portal-pad portal-gap" aria-labelledby="an-posting">
              <h2 id="an-posting" className="portal-h2">
                {t('employer.analytics.postingTitle')}
              </h2>
              <ol className="portal-cols" aria-label={t('employer.analytics.postingTitle')}>
                {a.posting.map((p, i) => (
                  <li key={p.month} className="portal-col" title={`${monthLabel(p.month)}: ${p.published}`}>
                    <span className="portal-col__value">{p.published}</span>
                    <span className="portal-col__bar" style={{ height: `${postBars[i]}%` }} aria-hidden="true" />
                    <span className="sm-visually-hidden">{monthLabel(p.month)}</span>
                  </li>
                ))}
              </ol>
              <ul className="portal-col-labels" aria-hidden="true">
                {a.posting.map((p) => (
                  <li key={p.month}>{monthLabel(p.month)}</li>
                ))}
              </ul>
            </section>
          </div>

          <section className="shell-card portal-gap" aria-labelledby="an-jobs">
            <div className="sm-tablebar">
              <h2 id="an-jobs" className="sm-tablebar__title">
                {t('employer.analytics.jobsTitle')}
              </h2>
            </div>
            <div className="sm-tablewrap">
              <table className="sm-table">
                <thead>
                  <tr>
                    <th scope="col">{t('employer.analytics.col.job')}</th>
                    <th scope="col" className="sm-num">{t('employer.analytics.col.views')}</th>
                    <th scope="col" className="sm-num">{t('employer.analytics.col.applications')}</th>
                    <th scope="col" className="sm-num">{t('employer.analytics.col.shortlisted')}</th>
                    <th scope="col" className="sm-num">{t('employer.analytics.col.interviewed')}</th>
                    <th scope="col" className="sm-num">{t('employer.analytics.col.selected')}</th>
                    <th scope="col">{t('employer.analytics.col.firstApplication')}</th>
                  </tr>
                </thead>
                <tbody>
                  {a.jobs.map((j) => (
                    <tr key={j.id}>
                      <td>
                        <Link href={`/jobs/${j.id}`} className="sm-link">
                          {j.title || t('employer.jobs.untitled')}
                        </Link>
                        <div className="sm-table__sub">
                          {tx(`status.job.${j.status}`)} · {fmtDate(j.published_at)}
                        </div>
                      </td>
                      <td className="sm-num">
                        {j.views === null ? t('employer.analytics.na') : fmtNumber(j.views)}
                        {j.views_partial ? '*' : ''}
                      </td>
                      <td className="sm-num">{j.applications === null ? t('employer.analytics.na') : fmtNumber(j.applications)}</td>
                      <td className="sm-num">{j.shortlisted === null ? t('employer.analytics.na') : fmtNumber(j.shortlisted)}</td>
                      <td className="sm-num">{j.interviewed === null ? t('employer.analytics.na') : fmtNumber(j.interviewed)}</td>
                      <td className="sm-num">{j.selected === null ? t('employer.analytics.na') : fmtNumber(j.selected)}</td>
                      <td>{j.applications === 0 ? t('employer.analytics.noApplicationsYet') : duration(j.first_application_hours)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {anyPartial ? <p className="portal-pad portal-muted">{t('employer.analytics.partialNote')}</p> : null}
          </section>
        </>
      )}

      <section className="shell-card portal-pad portal-gap" aria-labelledby="an-spend">
        <h2 id="an-spend" className="portal-h2">
          {t('employer.analytics.spendingTitle')}
        </h2>
        {a.spending ? (
          a.spending.paid_orders_all_time === 0 ? (
            <p className="portal-muted">{t('employer.analytics.noPurchases')}</p>
          ) : (
            <dl className="portal-dl">
              <dt>{t('employer.analytics.spentPeriod', { days })}</dt>
              <dd>
                {paiseToRupees(a.spending.paid_paise)} ·{' '}
                {t('employer.analytics.orders', { count: a.spending.paid_orders })}
              </dd>
              <dt>{t('employer.analytics.refunded')}</dt>
              <dd>{paiseToRupees(a.spending.refunded_paise)}</dd>
              <dt>{t('employer.analytics.spentAllTime')}</dt>
              <dd>
                {paiseToRupees(a.spending.paid_paise_all_time)} ·{' '}
                {t('employer.analytics.orders', { count: a.spending.paid_orders_all_time })}
              </dd>
              <dt>{t('employer.analytics.repeat')}</dt>
              <dd>
                {a.spending.repeat_purchaser
                  ? t('employer.analytics.repeatYes', { months: a.spending.purchase_months })
                  : t('employer.analytics.repeatNo')}
              </dd>
              <dt>{t('employer.analytics.packages')}</dt>
              <dd>{t('employer.analytics.packagesLine', { bundles: a.spending.bundles, featured: a.spending.featured })}</dd>
              <dt>{t('employer.analytics.lastPurchase')}</dt>
              <dd>{fmtDate(a.spending.last_paid_at)}</dd>
            </dl>
          )
        ) : (
          <p className="portal-muted">{t('employer.analytics.spendingHidden')}</p>
        )}
        <p className="portal-muted portal-gap">{t('employer.analytics.gstNote')}</p>
      </section>
    </>
  );
}
