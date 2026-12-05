import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid, paiseToRupees } from '@/lib/admin-ops';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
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

export const metadata: Metadata = { title: 'Employer' };
export const dynamic = 'force-dynamic';

interface Detail {
  company: Record<string, string | null> & { id: string; name: string; verification_state: string; account_status: string };
  members: {
    user_id: string;
    full_name: string | null;
    email: string | null;
    role: string;
    status: string;
    mobile_verified: boolean;
    email_verified: boolean;
    account_status: string;
    last_sign_in_at: string | null;
  }[];
  jobs: { id: string; title: string | null; status: string; published_at: string | null; expires_at: string | null; applications: number }[];
  job_counts: Record<string, number> | null;
  verification_history: { from: string | null; to: string; note: string | null; actor_kind: string; at: string }[];
  orders: { paid: number; paid_paise: number; credits: number };
  reports: { id: string; target_type: string; reason_code: string; status: string; created_at: string }[];
  moderation: ModerationEntry[];
  notes: Note[];
  can_manage: boolean;
}

const FIELDS = [
  'legal_name',
  'sector',
  'registration_type',
  'registration_number',
  'gstin',
  'contact_person',
  'contact_email',
  'contact_phone',
  'address_line',
  'locality',
  'pincode',
  'website',
] as const;

/** One employer: profile, verification review, suspension, team, jobs, reports and history. */
export default async function EmployerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'employers.read')) notFound();
  const [{ id }, sp, t] = await Promise.all([params, searchParams, adminT()]);
  if (!isUuid(id)) notFound();
  const res = await adminRead<Detail | null>('admin_company', { p_company: id });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  if (!res.data) notFound();
  const d = res.data;
  const c = d.company;
  const back = `/employers/${id}`;
  const v = c.verification_state;
  const canReview = d.can_manage && ['pending', 'under_review'].includes(v);

  return (
    <>
      <PageHeader title={c.name}>
        <StatusBadge t={t} status={v} />
        <StatusBadge t={t} status={c.account_status} />
      </PageHeader>
      <BackLink href="/employers" label={t('admin.employers.back')} />
      <OpBanner t={t} done={sp.done} error={sp.error} />

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="co-profile">
          <h2 id="co-profile" className="portal-h2">
            {t('admin.employers.profileTitle')}
          </h2>
          <dl className="portal-dl">
            {FIELDS.map((f) => (
              <div key={f} className="portal-inline">
                <dt>{t(`admin.employers.field.${f}`)}</dt>
                <dd>{c[f] || '—'}</dd>
              </div>
            ))}
            <div className="portal-inline">
              <dt>{t('admin.employers.col.registered')}</dt>
              <dd>{fmtDateTime(c.created_at)}</dd>
            </div>
          </dl>
          {c.description ? <p className="portal-prewrap portal-muted">{c.description}</p> : null}
          <p className="portal-muted">{t('admin.employers.documentsNote')}</p>
        </section>

        <section className="shell-card portal-pad" aria-labelledby="co-verify">
          <h2 id="co-verify" className="portal-h2">
            {t('admin.employers.verificationTitle')}
          </h2>
          <p>
            <StatusBadge t={t} status={v} />{' '}
            {c.verification_submitted_at ? t('admin.employers.submitted', { at: fmtDateTime(c.verification_submitted_at) }) : null}
          </p>
          {c.verification_note ? <p className="portal-muted">{c.verification_note}</p> : null}
          {canReview ? (
            <OpForm op="company_verification" back={back} hidden={{ id }}>
              <ReasonField
                id="verify-reason"
                label={t('admin.employers.verifyReason')}
                helper={t('admin.employers.verifyReasonHelp')}
                required={false}
              />
              <div className="portal-actions">
                {v === 'pending' ? <ActionButton value="start_review" label={t('admin.employers.action.start_review')} /> : null}
                <ActionButton value="verify" label={t('admin.employers.action.verify')} tone="success" />
                <ActionButton value="request_info" label={t('admin.employers.action.request_info')} />
                <ActionButton value="reject" label={t('admin.employers.action.reject')} tone="destructive" />
              </div>
            </OpForm>
          ) : d.can_manage && v === 'verified' ? (
            <OpForm op="company_verification" back={back} hidden={{ id }}>
              <ReasonField id="revoke-reason" label={t('admin.employers.revokeReason')} />
              <div className="portal-actions">
                <ActionButton value="reject" label={t('admin.employers.action.revoke')} tone="destructive" />
              </div>
            </OpForm>
          ) : (
            <p className="portal-muted">{t('admin.employers.noVerificationAction')}</p>
          )}
          <h3 className="portal-h3">{t('admin.employers.historyTitle')}</h3>
          {d.verification_history.length ? (
            <ul className="portal-history">
              {d.verification_history.map((h, i) => (
                <li key={i}>
                  <span className="portal-history__when">
                    {fmtDateTime(h.at)} · {t(`admin.common.actor.${h.actor_kind}`)}
                  </span>
                  <p>
                    {h.from ? `${t(`admin.statuses.${h.from}`)} → ` : ''}
                    {t(`admin.statuses.${h.to}`)}
                    {h.note ? ` — ${h.note}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="portal-muted">{t('admin.employers.noHistory')}</p>
          )}
        </section>
      </div>

      <section className="shell-card portal-pad portal-gap" aria-labelledby="co-status">
        <h2 id="co-status" className="portal-h2">
          {t('admin.employers.statusTitle')}
        </h2>
        <p>
          <StatusBadge t={t} status={c.account_status} /> {c.status_reason ? `— ${c.status_reason}` : null}
        </p>
        <p className="portal-muted">{t('admin.employers.suspendEffect')}</p>
        {d.can_manage ? (
          <OpForm op="company_status" back={back} hidden={{ id }}>
            <ReasonField id="status-reason" label={t('admin.reason')} helper={t('admin.reasonHelper')} />
            <div className="portal-actions">
              {c.account_status === 'active' ? (
                <ActionButton value="suspend" label={t('admin.employers.action.suspend')} tone="destructive" />
              ) : c.account_status === 'suspended' ? (
                <ActionButton value="reactivate" label={t('admin.employers.action.reactivate')} tone="success" />
              ) : null}
            </div>
          </OpForm>
        ) : null}
      </section>

      <section className="shell-card portal-gap" aria-labelledby="co-team">
        <div className="sm-tablebar">
          <h2 id="co-team" className="sm-tablebar__title">
            {t('admin.employers.teamTitle', { count: d.members.length })}
          </h2>
        </div>
        <div className="sm-tablewrap">
          <table className="sm-table">
            <thead>
              <tr>
                <th scope="col">{t('admin.employers.col.member')}</th>
                <th scope="col">{t('admin.employers.col.role')}</th>
                <th scope="col">{t('admin.employers.col.verified')}</th>
                <th scope="col">{t('admin.common.accountStatus')}</th>
                <th scope="col">{t('admin.employers.col.lastSignIn')}</th>
                <th scope="col">{t('admin.common.action')}</th>
              </tr>
            </thead>
            <tbody>
              {d.members.map((m) => (
                <tr key={m.user_id}>
                  <td>
                    {m.full_name ?? '—'}
                    <div className="sm-table__sub">{m.email ?? '—'}</div>
                  </td>
                  <td>
                    {t(`admin.employers.role.${m.role}`)}
                    {m.status !== 'active' ? <div className="sm-table__sub">{statusText(t, m.status)}</div> : null}
                  </td>
                  <td>
                    {m.email_verified ? t('admin.employers.emailOk') : t('admin.employers.emailNo')} ·{' '}
                    {m.mobile_verified ? t('admin.employers.mobileOk') : t('admin.employers.mobileNo')}
                  </td>
                  <td>
                    <StatusBadge t={t} status={m.account_status} />
                  </td>
                  <td>{fmtDateTime(m.last_sign_in_at)}</td>
                  <td>
                    {d.can_manage && ['active', 'suspended'].includes(m.account_status) ? (
                      <OpForm op="account_status" back={back} hidden={{ id: m.user_id }} className="sm-row">
                        <label className="sm-field">
                          <span className="sm-field__label">{t('admin.reason')}</span>
                          <input className="sm-input sm-input--md" name="reason" minLength={5} maxLength={1000} required />
                        </label>
                        {m.account_status === 'active' ? (
                          <ActionButton value="suspend" label={t('admin.employers.action.suspendLogin')} tone="destructive" />
                        ) : (
                          <ActionButton value="reactivate" label={t('admin.employers.action.reactivateLogin')} tone="success" />
                        )}
                      </OpForm>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="shell-card portal-gap" aria-labelledby="co-jobs">
        <div className="sm-tablebar">
          <h2 id="co-jobs" className="sm-tablebar__title">
            {t('admin.employers.jobsTitle')}
          </h2>
          <span className="portal-muted">
            {t('admin.employers.billingSummary', {
              paid: fmtNumber(d.orders.paid),
              amount: paiseToRupees(d.orders.paid_paise),
              credits: fmtNumber(d.orders.credits),
            })}
          </span>
        </div>
        {d.jobs.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.jobs.col.job')}</th>
                  <th scope="col">{t('admin.common.status')}</th>
                  <th scope="col">{t('admin.jobs.col.published')}</th>
                  <th scope="col">{t('admin.jobs.col.expires')}</th>
                  <th scope="col" className="sm-num">{t('admin.jobs.col.applications')}</th>
                </tr>
              </thead>
              <tbody>
                {d.jobs.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <Link href={`/jobs/${j.id}`} className="sm-link">
                        {j.title || t('employer.jobs.untitled')}
                      </Link>
                    </td>
                    <td>
                      <StatusBadge t={t} status={j.status} />
                    </td>
                    <td>{fmtDate(j.published_at)}</td>
                    <td>{fmtDate(j.expires_at)}</td>
                    <td className="sm-num">{fmtNumber(j.applications)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="portal-pad portal-muted">{t('admin.employers.noJobs')}</p>
        )}
      </section>

      {d.reports.length ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="co-reports">
          <h2 id="co-reports" className="portal-h2">
            {t('admin.employers.reportsTitle')}
          </h2>
          <ul className="portal-history">
            {d.reports.map((r) => (
              <li key={r.id}>
                <span className="portal-history__when">{fmtDateTime(r.created_at)}</span>
                <p>
                  <Link href={`/reports/${r.id}`} className="sm-link">
                    {t(`admin.reports.reason.${r.reason_code}`)}
                  </Link>{' '}
                  · <StatusBadge t={t} status={r.status} />
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ModerationHistory t={t} items={d.moderation} />
      <NotesSection t={t} notes={d.notes} targetType="company" targetId={id} back={back} />
    </>
  );
}

function statusText(t: (k: string) => string, s: string) {
  return t(`admin.statuses.${s}`);
}
