import Link from 'next/link';
import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import { InterviewTable } from '@/features/applicants/InterviewTable';
import { getInterviews } from '@/server/applicants';
import { getDashboard } from '@/server/insights';
import { can, getEmployerContext } from '@/server/employer';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Dashboard' };
export const dynamic = 'force-dynamic';

/**
 * Employer home (E3): KPIs for the jobs and applicants the member may see (D-95), jobs closing
 * within a week, recent applications and job changes, upcoming interviews. Figures the role may not
 * see are left out rather than shown as zero.
 */
export default async function EmployerDashboard() {
  const t = await getTranslator();
  const tx = t as unknown as (key: string, values?: Record<string, string | number>) => string;
  const ctx = await getEmployerContext();
  const seesApplicants =
    Boolean(ctx.company) && (can(ctx, 'applications.view_assigned') || can(ctx, 'applications.view_all'));
  const [d, upcoming] = await Promise.all([getDashboard(), seesApplicants ? getInterviews('upcoming', 5) : null]);
  if (!d) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  const n = (v: number | null | undefined) => fmtNumber(v ?? 0);
  const noJobsYet = d.jobs.active + d.jobs.paused + d.jobs.draft + d.jobs.payment_pending + d.jobs.suspended === 0;

  const stat = (label: string, value: string, href?: string) => {
    const body = (
      <>
        <p className="sm-stat__label">{label}</p>
        <p className="sm-stat__value">{value}</p>
      </>
    );
    return href ? (
      <Link key={label} href={href} className="sm-stat portal-stat-link">
        {body}
      </Link>
    ) : (
      <div key={label} className="sm-stat">
        {body}
      </div>
    );
  };

  return (
    <>
      <PageHeader title={t('employer.dashboard.title')}>
        {can(ctx, 'jobs.create') ? (
          <Link href="/jobs/new" className="sm-btn sm-btn--primary">
            {t('employer.nav.postJob')}
          </Link>
        ) : null}
      </PageHeader>
      <p className="portal-muted portal-gap">{t('employer.dashboard.asOf', { at: fmtDateTime(d.generated_at) })}</p>

      <section aria-labelledby="kpi-jobs" className="portal-gap">
        <h2 id="kpi-jobs" className="portal-h2">
          {t('employer.dashboard.jobsTitle')}
        </h2>
        <div className="portal-stats">
          {stat(t('employer.dashboard.kpi.active'), n(d.jobs.active), '/jobs?status=active')}
          {stat(t('employer.dashboard.kpi.expiring'), n(d.jobs.expiring_7d), '/jobs?status=active')}
          {stat(t('employer.dashboard.kpi.drafts'), n(d.jobs.draft + d.jobs.payment_pending), '/jobs?status=draft')}
          {d.jobs.paused ? stat(t('employer.dashboard.kpi.paused'), n(d.jobs.paused), '/jobs?status=paused') : null}
          {d.jobs.suspended ? stat(t('employer.dashboard.kpi.hidden'), n(d.jobs.suspended), '/jobs?status=suspended') : null}
          {d.credits !== null ? stat(t('employer.dashboard.kpi.credits'), n(d.credits), '/billing') : null}
        </div>
      </section>

      {d.applications ? (
        <section aria-labelledby="kpi-apps" className="portal-gap">
          <h2 id="kpi-apps" className="portal-h2">
            {t('employer.dashboard.applicantsTitle')}
          </h2>
          <div className="portal-stats">
            {stat(t('employer.dashboard.kpi.newWeek'), n(d.applications.new_7d), '/applicants')}
            {stat(t('employer.dashboard.kpi.unviewed'), n(d.applications.unviewed), '/applicants?status=applied')}
            {stat(t('employer.dashboard.kpi.shortlisted'), n(d.applications.shortlisted), '/applicants?status=shortlisted')}
            {stat(t('employer.dashboard.kpi.interviews'), n(d.interviews_upcoming), '/interviews')}
            {stat(t('employer.dashboard.kpi.selected'), n(d.applications.selected), '/applicants?status=selected')}
            {stat(t('employer.dashboard.kpi.total'), n(d.applications.total), '/applicants')}
          </div>
        </section>
      ) : null}

      {noJobsYet ? (
        <EmptyState
          icon="briefcase"
          tone="gold"
          title={t('employer.dashboard.emptyTitle')}
          body={t('employer.dashboard.emptyBody')}
        />
      ) : null}

      {d.expiring_jobs.length ? (
        <section className="shell-card portal-gap" aria-labelledby="expiring-title">
          <div className="sm-tablebar">
            <h2 id="expiring-title" className="sm-tablebar__title">
              {t('employer.dashboard.expiringTitle')}
            </h2>
          </div>
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('employer.dashboard.col.job')}</th>
                  <th scope="col">{t('employer.dashboard.col.closes')}</th>
                  {d.applications ? (
                    <th scope="col" className="sm-num">
                      {t('employer.dashboard.col.applicants')}
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {d.expiring_jobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <Link href={`/jobs/${j.id}`} className="sm-link">
                        {j.title || t('employer.jobs.untitled')}
                      </Link>
                    </td>
                    <td>{fmtDate(j.expires_at)}</td>
                    {d.applications ? <td className="sm-num">{n(j.applications)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="portal-pad portal-muted">{t('employer.dashboard.expiringHelp')}</p>
        </section>
      ) : null}

      {upcoming && upcoming.length ? (
        <section className="shell-card portal-gap" aria-labelledby="upcoming-title">
          <div className="portal-pad portal-spread">
            <h2 id="upcoming-title" className="portal-h2">
              {t('employer.dashboard.upcomingInterviews')}
            </h2>
            <Link href="/interviews" className="sm-link">
              {t('employer.dashboard.allInterviews')}
            </Link>
          </div>
          <InterviewTable items={upcoming} />
        </section>
      ) : null}

      <div className="portal-grid-2">
        {d.recent_applications ? (
          <section className="shell-card portal-pad portal-gap" aria-labelledby="recent-apps">
            <div className="portal-spread">
              <h2 id="recent-apps" className="portal-h2">
                {t('employer.dashboard.recentApplications')}
              </h2>
              <Link href="/applicants" className="sm-link">
                {t('employer.dashboard.allApplicants')}
              </Link>
            </div>
            {d.recent_applications.length ? (
              <ul className="portal-history">
                {d.recent_applications.map((a) => (
                  <li key={a.id}>
                    <span className="portal-history__when">{fmtDateTime(a.applied_at)}</span>
                    <p>
                      <Link href={`/applicants/${a.id}`} className="sm-link">
                        {a.name || t('employer.dashboard.candidate')}
                      </Link>{' '}
                      · {a.job_title || t('employer.jobs.untitled')} · {tx(`status.application.${a.status}`)}
                      {!a.viewed ? <span className="sm-tag sm-tag--outline">{t('employer.dashboard.new')}</span> : null}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="portal-muted">{t('employer.dashboard.noApplications')}</p>
            )}
          </section>
        ) : null}
        <section className="shell-card portal-pad portal-gap" aria-labelledby="recent-jobs">
          <h2 id="recent-jobs" className="portal-h2">
            {t('employer.dashboard.recentActivity')}
          </h2>
          {d.recent_job_events.length ? (
            <ul className="portal-history">
              {d.recent_job_events.map((e, i) => (
                <li key={`${e.job_id}-${e.at}-${i}`}>
                  <span className="portal-history__when">{fmtDateTime(e.at)}</span>
                  <p>
                    <Link href={`/jobs/${e.job_id}`} className="sm-link">
                      {e.job_title || t('employer.jobs.untitled')}
                    </Link>{' '}
                    → {tx(`status.job.${e.to}`)}
                    {e.actor_kind === 'admin' ? ` (${t('employer.dashboard.bySamarth')})` : ''}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="portal-muted">{t('employer.dashboard.noActivity')}</p>
          )}
        </section>
      </div>
    </>
  );
}
