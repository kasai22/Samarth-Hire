import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { paiseToRupees } from '@/lib/admin-ops';
import { fmtDateTime, fmtNumber } from '@/lib/format';
import { Stat } from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Admin overview' };
export const dynamic = 'force-dynamic';

interface Dashboard {
  generated_at: string;
  people: Record<string, number>;
  jobs: Record<string, number>;
  money: Record<string, number>;
  queues: Record<string, number>;
}

/** Executive dashboard: live counts from the database (admin_dashboard), never sample figures. */
export default async function AdminOverviewPage() {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'dashboard.view')) notFound();
  const t = await adminT();
  const res = await adminRead<Dashboard>('admin_dashboard');
  if (res.error !== undefined) {
    return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  }
  const d = res.data;
  const n = (v: number | undefined) => fmtNumber(v ?? 0);
  const q = d.queues;
  const queues: { key: string; value: number; href: string }[] = [
    { key: 'verification', value: q.verification ?? 0, href: '/employers?verification=queue' },
    { key: 'reports_open', value: q.reports_open ?? 0, href: '/reports' },
    { key: 'job_edits', value: q.job_edits ?? 0, href: '/job-edits' },
    { key: 'payment_exceptions', value: q.payment_exceptions ?? 0, href: '/orders?filter=exceptions' },
    { key: 'refunds', value: q.refunds ?? 0, href: '/refunds' },
    { key: 'payouts', value: q.payouts ?? 0, href: '/rewards' },
    { key: 'deletion_requests', value: q.deletion_requests ?? 0, href: '/data-requests' },
    { key: 'data_requests_overdue', value: q.data_requests_overdue ?? 0, href: '/data-requests' },
  ];

  return (
    <>
      <PageHeader title={t('admin.dashboard.title')} />
      <p className="portal-muted portal-gap">{t('admin.dashboard.asOf', { at: fmtDateTime(d.generated_at) })}</p>

      <section aria-labelledby="dash-queues" className="portal-gap">
        <h2 id="dash-queues" className="portal-h2">
          {t('admin.dashboard.queuesTitle')}
        </h2>
        <div className="portal-stats">
          {queues.map((x) => (
            <Stat key={x.key} label={t(`admin.dashboard.queue.${x.key}`)} value={n(x.value)} href={x.href} />
          ))}
        </div>
      </section>

      <section aria-labelledby="dash-people" className="portal-gap">
        <h2 id="dash-people" className="portal-h2">
          {t('admin.dashboard.peopleTitle')}
        </h2>
        <div className="portal-stats">
          <Stat label={t('admin.dashboard.m.employees_registered')} value={n(d.people.employees_registered)} href="/candidates" />
          <Stat label={t('admin.dashboard.m.candidates_active')} value={n(d.people.candidates_active)} />
          <Stat label={t('admin.dashboard.m.employers_registered')} value={n(d.people.employers_registered)} href="/employers" />
          <Stat label={t('admin.dashboard.m.employers_verified')} value={n(d.people.employers_verified)} href="/employers?verification=verified" />
          <Stat label={t('admin.dashboard.m.candidates_suspended')} value={n(d.people.candidates_suspended)} href="/candidates?status=suspended" />
          <Stat label={t('admin.dashboard.m.employers_suspended')} value={n(d.people.employers_suspended)} href="/employers?status=suspended" />
        </div>
      </section>

      <section aria-labelledby="dash-jobs" className="portal-gap">
        <h2 id="dash-jobs" className="portal-h2">
          {t('admin.dashboard.jobsTitle')}
        </h2>
        <div className="portal-stats">
          <Stat label={t('admin.dashboard.m.jobs_active')} value={n(d.jobs.active)} href="/jobs?status=active" />
          <Stat label={t('admin.dashboard.m.jobs_expired')} value={n(d.jobs.expired)} href="/jobs?status=expired" />
          <Stat label={t('admin.dashboard.m.jobs_suspended')} value={n(d.jobs.suspended)} href="/jobs?status=suspended" />
          <Stat label={t('admin.dashboard.m.posts_this_month')} value={n(d.jobs.posts_this_month)} />
          <Stat label={t('admin.dashboard.m.applications_total')} value={n(d.jobs.applications_total)} />
          <Stat label={t('admin.dashboard.m.applications_this_month')} value={n(d.jobs.applications_this_month)} />
        </div>
      </section>

      <section aria-labelledby="dash-money" className="portal-gap">
        <h2 id="dash-money" className="portal-h2">
          {t('admin.dashboard.moneyTitle')}
        </h2>
        <div className="portal-stats">
          <Stat label={t('admin.dashboard.m.orders_paid')} value={n(d.money.orders_paid)} href="/orders?filter=paid" />
          <Stat label={t('admin.dashboard.m.revenue')} value={paiseToRupees(d.money.revenue_paise)} />
          <Stat label={t('admin.dashboard.m.revenue_month')} value={paiseToRupees(d.money.revenue_month_paise)} />
          <Stat label={t('admin.dashboard.m.refunded')} value={paiseToRupees(d.money.refunded_paise)} href="/refunds?filter=closed" />
          <Stat label={t('admin.dashboard.m.payouts_pending')} value={`${n(d.money.payouts_pending)} · ₹${n(d.money.payouts_pending_rupees)}`} href="/rewards" />
        </div>
        <p className="portal-muted">{t('admin.dashboard.moneyNote')}</p>
      </section>
    </>
  );
}
