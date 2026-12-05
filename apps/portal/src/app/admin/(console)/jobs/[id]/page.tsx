import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid } from '@/lib/admin-ops';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import {
  BackLink,
  JobModerationForm,
  ModerationHistory,
  NotesSection,
  OpBanner,
  StatusBadge,
  statusLabel,
  type ModerationEntry,
  type Note,
} from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Job' };
export const dynamic = 'force-dynamic';

interface Detail {
  job: {
    id: string;
    title: string | null;
    description: string | null;
    status: string;
    moderation_reason: string | null;
    sector: string | null;
    category: string | null;
    locality_name: string | null;
    salary_min: number | null;
    salary_max: number | null;
    salary_period: string | null;
    salary_disclosed: boolean;
    vacancies: number | null;
    published_at: string | null;
    expires_at: string | null;
    created_at: string;
    created_by_name: string | null;
  };
  company: { id: string; name: string; verification_state: string; account_status: string } | null;
  status_history: { from: string | null; to: string; actor_kind: string; reason_code: string | null; note: string | null; at: string }[];
  reports: { id: string; reason_code: string; description: string | null; status: string; reporter_role: string; created_at: string }[];
  applications: number;
  revisions_open: number;
  moderation: ModerationEntry[];
  notes: Note[];
  can_moderate: boolean;
}

/** One listing: details, reports, status history and moderation (jobs.read; actions jobs.moderate). */
export default async function AdminJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'jobs.read')) notFound();
  const [{ id }, sp, t] = await Promise.all([params, searchParams, adminT()]);
  if (!isUuid(id)) notFound();
  const res = await adminRead<Detail | null>('admin_job', { p_job: id });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  if (!res.data) notFound();
  const d = res.data;
  const j = d.job;
  const back = `/jobs/${id}`;
  const salary = !j.salary_disclosed
    ? t('admin.jobs.salaryHidden')
    : `₹${fmtNumber(j.salary_min)}${j.salary_max && j.salary_max !== j.salary_min ? `–₹${fmtNumber(j.salary_max)}` : ''}${j.salary_period ? ` / ${j.salary_period}` : ''}`;

  return (
    <>
      <PageHeader title={j.title || t('admin.jobs.untitled')}>
        <StatusBadge t={t} status={j.status} />
      </PageHeader>
      <BackLink href="/jobs" label={t('admin.jobs.back')} />
      <OpBanner t={t} done={sp.done} error={sp.error} />
      {d.revisions_open > 0 ? (
        <div className="sm-banner sm-banner--info portal-gap" role="note">
          <div className="sm-banner__body">
            {t('admin.jobs.revisionsOpen', { count: d.revisions_open })}{' '}
            <Link href="/job-edits" className="sm-link">
              {t('admin.nav.jobEdits')}
            </Link>
          </div>
        </div>
      ) : null}

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="job-details">
          <h2 id="job-details" className="portal-h2">
            {t('admin.jobs.detailsTitle')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('admin.jobs.col.company')}</dt>
            <dd>
              {d.company ? (
                <>
                  <Link href={`/employers/${d.company.id}`} className="sm-link">
                    {d.company.name}
                  </Link>{' '}
                  <StatusBadge t={t} status={d.company.verification_state} />{' '}
                  {d.company.account_status !== 'active' ? <StatusBadge t={t} status={d.company.account_status} /> : null}
                </>
              ) : (
                '—'
              )}
            </dd>
            <dt>{t('admin.jobs.field.sector')}</dt>
            <dd>
              {j.sector ?? '—'}
              {j.category ? ` · ${j.category}` : ''}
            </dd>
            <dt>{t('admin.jobs.field.locality')}</dt>
            <dd>{j.locality_name ?? '—'}</dd>
            <dt>{t('admin.jobs.field.salary')}</dt>
            <dd>{salary}</dd>
            <dt>{t('admin.jobs.col.applications')}</dt>
            <dd>{fmtNumber(d.applications)}</dd>
            <dt>{t('admin.jobs.col.published')}</dt>
            <dd>{fmtDateTime(j.published_at)}</dd>
            <dt>{t('admin.jobs.col.expires')}</dt>
            <dd>{fmtDateTime(j.expires_at)}</dd>
            <dt>{t('admin.jobs.field.postedBy')}</dt>
            <dd>{j.created_by_name ?? '—'}</dd>
            {j.moderation_reason ? (
              <>
                <dt>{t('admin.jobs.reasonCode')}</dt>
                <dd>{t(`admin.jobs.modReason.${j.moderation_reason}`)}</dd>
              </>
            ) : null}
          </dl>
        </section>

        <section className="shell-card portal-pad" aria-labelledby="job-moderate">
          <h2 id="job-moderate" className="portal-h2">
            {t('admin.jobs.moderateTitle')}
          </h2>
          {d.can_moderate ? (
            <JobModerationForm t={t} jobId={id} status={j.status} back={back} />
          ) : (
            <p className="portal-muted">{t('admin.common.readOnly')}</p>
          )}
        </section>
      </div>

      <section className="shell-card portal-pad portal-gap" aria-labelledby="job-desc">
        <h2 id="job-desc" className="portal-h2">
          {t('admin.jobs.descriptionTitle')}
        </h2>
        <p className="portal-prewrap">{j.description || '—'}</p>
      </section>

      <section className="shell-card portal-gap" aria-labelledby="job-reports">
        <div className="sm-tablebar">
          <h2 id="job-reports" className="sm-tablebar__title">
            {t('admin.jobs.reportsTitle', { count: d.reports.length })}
          </h2>
        </div>
        {d.reports.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.reports.col.reason')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col">{t('admin.reports.col.reporter')}</th>
                  <th scope="col">{t('admin.reports.col.received')}</th>
                </tr>
              </thead>
              <tbody>
                {d.reports.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/reports/${r.id}`} className="sm-link">
                        {t(`admin.reports.reason.${r.reason_code}`)}
                      </Link>
                      {r.description ? <div className="sm-table__sub">{r.description}</div> : null}
                    </td>
                    <td>
                      <StatusBadge t={t} status={r.status} />
                    </td>
                    <td>{t(`admin.common.role.${r.reporter_role}`)}</td>
                    <td>{fmtDate(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-pad portal-muted">{t('admin.jobs.noReports')}</p>
        )}
      </section>

      <section className="shell-card portal-pad portal-gap" aria-labelledby="job-history">
        <h2 id="job-history" className="portal-h2">
          {t('admin.jobs.historyTitle')}
        </h2>
        {d.status_history.length ? (
          <ul className="portal-history">
            {d.status_history.map((h, i) => (
              <li key={`${h.at}-${i}`}>
                <span className="portal-history__when">
                  {fmtDateTime(h.at)} · {t(`admin.common.actor.${h.actor_kind}`)}
                </span>
                <p>
                  {statusLabel(t, h.from)} → <strong>{statusLabel(t, h.to)}</strong>
                  {h.note ? <span className="portal-prewrap"> — {h.note}</span> : null}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="portal-muted">{t('admin.jobs.noHistory')}</p>
        )}
      </section>

      <ModerationHistory t={t} items={d.moderation} />
      <NotesSection t={t} notes={d.notes} targetType="job" targetId={id} back={back} />
    </>
  );
}
