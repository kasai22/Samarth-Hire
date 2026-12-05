import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid } from '@/lib/admin-ops';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  ActionButton,
  BackLink,
  JobModerationForm,
  ModerationHistory,
  NotesSection,
  OpBanner,
  OpForm,
  ReasonField,
  StatusBadge,
  type ModerationEntry,
  type Note,
} from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Report' };
export const dynamic = 'force-dynamic';

interface Detail {
  report: {
    id: string;
    target_type: 'job' | 'company' | 'candidate';
    target_id: string;
    reason_code: string;
    description: string | null;
    status: string;
    reporter_role: string;
    reporter_id: string;
    created_at: string;
    resolution_note: string | null;
    resolved_at: string | null;
    resolved_by_name: string | null;
  };
  job: {
    id: string;
    title: string | null;
    status: string;
    description: string | null;
    company_id: string;
    company_name: string;
    company_status: string;
    company_verification: string;
    published_at: string | null;
    expires_at: string | null;
    moderation_reason: string | null;
  } | null;
  others: { id: string; reason_code: string; status: string; description: string | null; created_at: string }[];
  moderation: ModerationEntry[];
  notes: Note[];
  can_moderate: boolean;
}

const OPEN = ['open', 'investigating', 'escalated'];

/** One report: what was reported, the workflow, and the moderation it can lead to (reports.manage). */
export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'reports.manage')) notFound();
  const [{ id }, sp, t] = await Promise.all([params, searchParams, adminT()]);
  if (!isUuid(id)) notFound();
  const res = await adminRead<Detail | null>('admin_report', { p_report: id });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  if (!res.data) notFound();
  const d = res.data;
  const r = d.report;
  const back = `/reports/${id}`;
  const isOpen = OPEN.includes(r.status);
  const targetHref =
    r.target_type === 'job' ? `/jobs/${r.target_id}` : r.target_type === 'company' ? `/employers/${r.target_id}` : `/candidates/${r.target_id}`;

  return (
    <>
      <PageHeader title={t(`admin.reports.reason.${r.reason_code}`)}>
        <StatusBadge t={t} status={r.status} />
      </PageHeader>
      <BackLink href="/reports" label={t('admin.reports.back')} />
      <OpBanner t={t} done={sp.done} error={sp.error} />

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="rep-details">
          <h2 id="rep-details" className="portal-h2">
            {t('admin.reports.detailsTitle')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('admin.reports.col.target')}</dt>
            <dd>
              {t(`admin.reports.targetType.${r.target_type}`)} ·{' '}
              <Link href={targetHref} className="sm-link">
                {d.job?.title ?? t('admin.reports.openTarget')}
              </Link>
            </dd>
            <dt>{t('admin.reports.col.reporter')}</dt>
            <dd>
              {r.reporter_role === 'candidate' ? (
                <Link href={`/candidates/${r.reporter_id}`} className="sm-link">
                  {t('admin.common.role.candidate')}
                </Link>
              ) : (
                t(`admin.common.role.${r.reporter_role}`)
              )}
            </dd>
            <dt>{t('admin.reports.col.received')}</dt>
            <dd>{fmtDateTime(r.created_at)}</dd>
            <dt>{t('admin.reports.field.description')}</dt>
            <dd className="portal-prewrap">{r.description || '—'}</dd>
            {r.resolved_at ? (
              <>
                <dt>{t('admin.reports.field.closed')}</dt>
                <dd>
                  {fmtDateTime(r.resolved_at)} · {r.resolved_by_name ?? '—'}
                  {r.resolution_note ? <div className="portal-prewrap">{r.resolution_note}</div> : null}
                </dd>
              </>
            ) : null}
          </dl>
        </section>

        <section className="shell-card portal-pad" aria-labelledby="rep-workflow">
          <h2 id="rep-workflow" className="portal-h2">
            {t('admin.reports.workflowTitle')}
          </h2>
          <OpForm op="report_update" back={back} hidden={{ id }}>
            <ReasonField
              id="rep-note"
              label={t('admin.reports.note')}
              helper={t('admin.reports.noteHelp')}
              required={false}
            />
            <div className="portal-actions">
              {r.status === 'open' ? <ActionButton value="investigate" label={t('admin.reports.investigate')} /> : null}
              {isOpen && r.status !== 'escalated' ? (
                <ActionButton value="escalate" label={t('admin.reports.escalate')} />
              ) : null}
              {isOpen ? <ActionButton value="resolve" label={t('admin.reports.resolve')} tone="success" /> : null}
              {isOpen ? <ActionButton value="dismiss" label={t('admin.reports.dismiss')} tone="destructive" /> : null}
              {!isOpen ? <ActionButton value="reopen" label={t('admin.reports.reopen')} /> : null}
            </div>
          </OpForm>
        </section>
      </div>

      {d.job ? (
        <div className="portal-grid-2">
          <section className="shell-card portal-pad portal-gap" aria-labelledby="rep-job">
            <h2 id="rep-job" className="portal-h2">
              {t('admin.reports.jobTitle')}
            </h2>
            <dl className="portal-dl">
              <dt>{t('admin.jobs.col.job')}</dt>
              <dd>
                <Link href={`/jobs/${d.job.id}`} className="sm-link">
                  {d.job.title || t('admin.jobs.untitled')}
                </Link>{' '}
                <StatusBadge t={t} status={d.job.status} />
              </dd>
              <dt>{t('admin.jobs.col.company')}</dt>
              <dd>
                <Link href={`/employers/${d.job.company_id}`} className="sm-link">
                  {d.job.company_name}
                </Link>{' '}
                <StatusBadge t={t} status={d.job.company_verification} />{' '}
                {d.job.company_status !== 'active' ? <StatusBadge t={t} status={d.job.company_status} /> : null}
              </dd>
              <dt>{t('admin.jobs.col.expires')}</dt>
              <dd>{fmtDate(d.job.expires_at)}</dd>
            </dl>
            <p className="portal-prewrap portal-gap">{d.job.description || '—'}</p>
          </section>
          <section className="shell-card portal-pad portal-gap" aria-labelledby="rep-moderate">
            <h2 id="rep-moderate" className="portal-h2">
              {t('admin.jobs.moderateTitle')}
            </h2>
            <p className="portal-muted">{t('admin.reports.moderateHelp')}</p>
            {d.can_moderate ? (
              <JobModerationForm t={t} jobId={d.job.id} status={d.job.status} back={back} reportId={id} />
            ) : (
              <p className="portal-muted">{t('admin.common.readOnly')}</p>
            )}
          </section>
        </div>
      ) : (
        <section className="shell-card portal-pad portal-gap">
          <p>
            {t('admin.reports.actOnTarget')}{' '}
            <Link href={targetHref} className="sm-link">
              {t('admin.reports.openTarget')}
            </Link>
          </p>
        </section>
      )}

      {d.others.length ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="rep-others">
          <h2 id="rep-others" className="portal-h2">
            {t('admin.reports.othersTitle', { count: d.others.length })}
          </h2>
          <ul className="portal-history">
            {d.others.map((o) => (
              <li key={o.id}>
                <span className="portal-history__when">{fmtDateTime(o.created_at)}</span>
                <Link href={`/reports/${o.id}`} className="sm-link">
                  {t(`admin.reports.reason.${o.reason_code}`)}
                </Link>{' '}
                <StatusBadge t={t} status={o.status} />
                {o.description ? <p className="portal-prewrap">{o.description}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ModerationHistory t={t} items={d.moderation} />
      <NotesSection t={t} notes={d.notes} targetType="report" targetId={id} back={back} />
    </>
  );
}
