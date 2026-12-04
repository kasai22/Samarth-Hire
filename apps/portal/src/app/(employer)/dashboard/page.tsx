import Link from 'next/link';
import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { InterviewTable } from '@/features/applicants/InterviewTable';
import { getInterviews } from '@/server/applicants';
import { can, getEmployerContext } from '@/server/employer';
import { EmptyState, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Dashboard' };

/** Employer home. KPIs arrive with E3; upcoming interviews are shown now (brief §9, D-85). */
export default async function EmployerDashboard() {
  const t = await getTranslator();
  const ctx = await getEmployerContext();
  const seesApplicants =
    Boolean(ctx.company) && (can(ctx, 'applications.view_assigned') || can(ctx, 'applications.view_all'));
  const upcoming = seesApplicants ? await getInterviews('upcoming', 5) : null;
  return (
    <>
      <PageHeader title={t('employer.dashboard.title')} />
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
      <EmptyState
        icon="briefcase"
        tone="gold"
        title={t('employer.dashboard.emptyTitle')}
        body={t('employer.dashboard.emptyBody')}
      />
    </>
  );
}
