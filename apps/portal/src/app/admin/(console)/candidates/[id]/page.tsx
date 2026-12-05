import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid } from '@/lib/admin-ops';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  ActionButton,
  BackLink,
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

export const metadata: Metadata = { title: 'Candidate' };
export const dynamic = 'force-dynamic';

interface Detail {
  account: {
    user_id: string;
    account_status: string;
    status_reason: string | null;
    status_changed_at: string | null;
    created_at: string;
    language: string;
    last_sign_in_at: string | null;
  };
  profile: {
    full_name: string | null;
    mobile: string | null;
    locality: string | null;
    pincode: string | null;
    education_code: string | null;
    experience_code: string | null;
    skill_codes: string[];
    preferred_role: string | null;
    completed_at: string | null;
    updated_at: string | null;
  };
  files: { id: string; name: string; status: string; size_bytes: number; created_at: string }[];
  applications: { id: string; job_id: string; job_title: string | null; company: string; status: string; applied_at: string }[];
  reports_filed: { id: string; target_type: string; reason_code: string; status: string; created_at: string }[];
  reports_against: { id: string; reason_code: string; status: string; created_at: string }[];
  referral_flags: number;
  data_requests: { id: string; type: string; status: string; created_at: string }[];
  moderation: ModerationEntry[];
  notes: Note[];
  can_manage: boolean;
}

/** One candidate (the view is written to the data-access log). Suspension, CV access, requests. */
export default async function CandidatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'candidates.read')) notFound();
  const [{ id }, sp, t] = await Promise.all([params, searchParams, adminT()]);
  if (!isUuid(id)) notFound();
  const res = await adminRead<Detail | null>('admin_candidate', { p_user: id });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  if (!res.data) notFound();
  const d = res.data;
  const p = d.profile;
  const back = `/candidates/${id}`;
  const status = d.account.account_status;

  return (
    <>
      <PageHeader title={p.full_name || t('admin.candidates.noName')}>
        <StatusBadge t={t} status={status} />
      </PageHeader>
      <BackLink href="/candidates" label={t('admin.candidates.back')} />
      <OpBanner t={t} done={sp.done} error={sp.error} />
      <p className="sm-banner sm-banner--info portal-gap" role="note">
        <span className="sm-banner__body">{t('admin.candidates.viewLogged')}</span>
      </p>

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="cand-profile">
          <h2 id="cand-profile" className="portal-h2">
            {t('admin.candidates.profileTitle')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('admin.candidates.field.mobile')}</dt>
            <dd>{p.mobile ?? '—'}</dd>
            <dt>{t('admin.candidates.field.locality')}</dt>
            <dd>
              {p.locality ?? '—'} {p.pincode ? `· ${p.pincode}` : ''}
            </dd>
            <dt>{t('admin.candidates.field.role')}</dt>
            <dd>{p.preferred_role ?? '—'}</dd>
            <dt>{t('admin.candidates.field.education')}</dt>
            <dd>{p.education_code ?? '—'}</dd>
            <dt>{t('admin.candidates.field.experience')}</dt>
            <dd>{p.experience_code ?? '—'}</dd>
            <dt>{t('admin.candidates.field.skills')}</dt>
            <dd>{p.skill_codes?.length ? p.skill_codes.join(', ') : '—'}</dd>
            <dt>{t('admin.candidates.field.completed')}</dt>
            <dd>{fmtDateTime(p.completed_at)}</dd>
            <dt>{t('admin.candidates.col.joined')}</dt>
            <dd>{fmtDateTime(d.account.created_at)}</dd>
            <dt>{t('admin.candidates.field.lastSignIn')}</dt>
            <dd>{fmtDateTime(d.account.last_sign_in_at)}</dd>
            <dt>{t('admin.candidates.field.referralFlags')}</dt>
            <dd>{d.referral_flags}</dd>
          </dl>
        </section>

        <section className="shell-card portal-pad" aria-labelledby="cand-status">
          <h2 id="cand-status" className="portal-h2">
            {t('admin.candidates.statusTitle')}
          </h2>
          <p>
            <StatusBadge t={t} status={status} /> {d.account.status_reason ? `— ${d.account.status_reason}` : null}
          </p>
          {d.can_manage && (status === 'active' || status === 'suspended') ? (
            <OpForm op="account_status" back={back} hidden={{ id }}>
              <ReasonField id="cand-reason" label={t('admin.reason')} helper={t('admin.candidates.suspendHelp')} />
              <div className="portal-actions">
                {status === 'active' ? (
                  <ActionButton value="suspend" label={t('admin.candidates.suspend')} tone="destructive" />
                ) : (
                  <ActionButton value="reactivate" label={t('admin.candidates.reactivate')} tone="success" />
                )}
              </div>
            </OpForm>
          ) : (
            <p className="portal-muted">{t('admin.candidates.noStatusAction')}</p>
          )}
        </section>
      </div>

      <section className="shell-card portal-pad portal-gap" aria-labelledby="cand-cv">
        <h2 id="cand-cv" className="portal-h2">
          {t('admin.candidates.cvTitle')}
        </h2>
        <p className="portal-muted">{t('admin.candidates.cvRule')}</p>
        {d.files.length ? (
          <ul className="portal-history">
            {d.files.map((f) => (
              <li key={f.id}>
                <span className="portal-history__when">
                  {fmtDateTime(f.created_at)} · {t(`admin.statuses.${f.status}`)}
                </span>
                <form method="post" action="/api/v1/admin/cv" className="sm-row">
                  <input type="hidden" name="fileId" value={f.id} />
                  <input type="hidden" name="candidateId" value={id} />
                  <span>{f.name}</span>
                  <label className="sm-field">
                    <span className="sm-field__label">{t('admin.candidates.cvReason')}</span>
                    <input className="sm-input sm-input--md" name="reason" minLength={10} maxLength={500} required />
                  </label>
                  <button type="submit" className="sm-btn sm-btn--secondary sm-btn--sm">
                    {t('admin.candidates.openCv')}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="portal-muted">{t('admin.candidates.noCv')}</p>
        )}
      </section>

      <section className="shell-card portal-gap" aria-labelledby="cand-apps">
        <div className="sm-tablebar">
          <h2 id="cand-apps" className="sm-tablebar__title">
            {t('admin.candidates.applicationsTitle', { count: d.applications.length })}
          </h2>
        </div>
        {d.applications.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.jobs.col.job')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col">{t('admin.candidates.col.applied')}</th>
                </tr>
              </thead>
              <tbody>
                {d.applications.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link href={`/jobs/${a.job_id}`} className="sm-link">
                        {a.job_title || t('employer.jobs.untitled')}
                      </Link>
                      <div className="sm-table__sub">{a.company}</div>
                    </td>
                    <td>{t(`status.application.${a.status}`)}</td>
                    <td>{fmtDate(a.applied_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-pad portal-muted">{t('admin.candidates.noApplications')}</p>
        )}
      </section>

      <div className="portal-grid-2">
        <section className="shell-card portal-pad portal-gap" aria-labelledby="cand-reports">
          <h2 id="cand-reports" className="portal-h2">
            {t('admin.candidates.reportsTitle')}
          </h2>
          {[...d.reports_against, ...d.reports_filed].length ? (
            <ul className="portal-history">
              {d.reports_against.map((r) => (
                <li key={r.id}>
                  <span className="portal-history__when">
                    {fmtDateTime(r.created_at)} · {t('admin.candidates.reportAgainst')}
                  </span>
                  <Link href={`/reports/${r.id}`} className="sm-link">
                    {t(`admin.reports.reason.${r.reason_code}`)}
                  </Link>{' '}
                  <StatusBadge t={t} status={r.status} />
                </li>
              ))}
              {d.reports_filed.map((r) => (
                <li key={r.id}>
                  <span className="portal-history__when">
                    {fmtDateTime(r.created_at)} · {t('admin.candidates.reportFiled')}
                  </span>
                  <Link href={`/reports/${r.id}`} className="sm-link">
                    {t(`admin.reports.reason.${r.reason_code}`)}
                  </Link>{' '}
                  <StatusBadge t={t} status={r.status} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="portal-muted">{t('admin.candidates.noReports')}</p>
          )}
        </section>
        <section className="shell-card portal-pad portal-gap" aria-labelledby="cand-requests">
          <h2 id="cand-requests" className="portal-h2">
            {t('admin.candidates.requestsTitle')}
          </h2>
          {d.data_requests.length ? (
            <ul className="portal-history">
              {d.data_requests.map((r) => (
                <li key={r.id}>
                  <span className="portal-history__when">{fmtDateTime(r.created_at)}</span>
                  <Link href={`/data-requests/${r.id}`} className="sm-link">
                    {t(`admin.dataRequests.type.${r.type}`)}
                  </Link>{' '}
                  <StatusBadge t={t} status={r.status} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="portal-muted">{t('admin.candidates.noRequests')}</p>
          )}
          {status !== 'deleted' ? (
            <OpForm op="data_request_create" back="/data-requests" hidden={{ id }}>
              <div className="sm-field">
                <label className="sm-field__label" htmlFor="dr-type">
                  {t('admin.dataRequests.recordTitle')}
                </label>
                <div className="sm-select-wrap">
                  <select id="dr-type" name="type" className="sm-select" defaultValue="deletion">
                    {(['deletion', 'export', 'correction'] as const).map((x) => (
                      <option key={x} value={x}>
                        {t(`admin.dataRequests.type.${x}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <ReasonField id="dr-note" label={t('admin.dataRequests.receivedHow')} />
              <div className="portal-form__actions">
                <button type="submit" className="sm-btn sm-btn--secondary sm-btn--sm">
                  {t('admin.dataRequests.record')}
                </button>
              </div>
            </OpForm>
          ) : null}
        </section>
      </div>

      <ModerationHistory t={t} items={d.moderation} />
      <NotesSection t={t} notes={d.notes} targetType="candidate" targetId={id} back={back} />
    </>
  );
}
