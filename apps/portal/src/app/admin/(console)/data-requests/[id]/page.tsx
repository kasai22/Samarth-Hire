import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUuid } from '@/lib/admin-ops';
import { fmtDateTime } from '@/lib/format';
import {
  ActionButton,
  BackLink,
  CheckField,
  NotesSection,
  OpBanner,
  OpForm,
  ReasonField,
  StatusBadge,
  type Note,
} from '@/features/admin/console';
import { NavigatingForm } from '@/features/admin/NavigatingForm';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { Badge, LoadError, PageHeader } from '@/ui/States';
import { eraseCandidate } from '../../ops-actions';

export const metadata: Metadata = { title: 'Data request' };
export const dynamic = 'force-dynamic';

interface Detail {
  request: {
    id: string;
    user_id: string;
    type: 'deletion' | 'export' | 'correction';
    status: string;
    notes: string | null;
    source: string;
    identity_status: string;
    identity_method: string | null;
    identity_checked_at: string | null;
    resolution_note: string | null;
    erasure_started_at: string | null;
    erasure_completed_at: string | null;
    due_at: string;
    created_at: string;
    completed_at: string | null;
    overdue: boolean;
    handled_by_name: string | null;
  };
  subject: {
    user_id: string;
    role: string;
    account_status: string;
    created_at: string;
    name: string | null;
    mobile: string | null;
    email: string | null;
    applications: number;
    files: number;
    open_payouts: number;
    company_member: boolean;
  };
  history: { action: string; at: string; after: { note?: string | null; action?: string } | null }[];
  notes: Note[];
  can_erase: boolean;
}

/**
 * One privacy request (data_requests.manage): identity check, processing, export, controlled
 * erasure and closing. A deletion is completed only after the erasure has run — never because the
 * account is blocked (D-113).
 */
export default async function DataRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'data_requests.manage')) notFound();
  const [{ id }, sp, t] = await Promise.all([params, searchParams, adminT()]);
  if (!isUuid(id)) notFound();
  const res = await adminRead<Detail | null>('admin_data_request', { p_request: id });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  if (!res.data) notFound();
  const d = res.data;
  const r = d.request;
  const s = d.subject;
  const back = `/data-requests/${id}`;
  const closed = r.status === 'completed' || r.status === 'rejected';
  const verified = r.identity_status === 'verified';
  const erasureDone = Boolean(r.erasure_completed_at);
  const erasable = d.can_erase && r.status === 'in_progress' && verified && !erasureDone && s.open_payouts === 0;
  const subjectHref = s.role === 'candidate' ? `/candidates/${s.user_id}` : null;

  return (
    <>
      <PageHeader title={t(`admin.dataRequests.type.${r.type}`)}>
        <StatusBadge t={t} status={r.status} />
      </PageHeader>
      <BackLink href="/data-requests" label={t('admin.dataRequests.back')} />
      <OpBanner t={t} done={sp.done} error={sp.error} />

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="dr-request">
          <h2 id="dr-request" className="portal-h2">
            {t('admin.dataRequests.requestTitle')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('admin.dataRequests.field.received')}</dt>
            <dd>
              {fmtDateTime(r.created_at)} · {t(`admin.dataRequests.source.${r.source}`)}
            </dd>
            <dt>{t('admin.dataRequests.col.due')}</dt>
            <dd>
              {fmtDateTime(r.due_at)} {r.overdue ? <Badge tone="rejected">{t('admin.dataRequests.overdue')}</Badge> : null}
            </dd>
            <dt>{t('admin.dataRequests.field.details')}</dt>
            <dd className="portal-prewrap">{r.notes || '—'}</dd>
            <dt>{t('admin.dataRequests.col.identity')}</dt>
            <dd>
              {t(`admin.dataRequests.identity.${r.identity_status}`)}
              {r.identity_method ? <div className="sm-table__sub">{r.identity_method}</div> : null}
              {r.identity_checked_at ? <div className="sm-table__sub">{fmtDateTime(r.identity_checked_at)}</div> : null}
            </dd>
            <dt>{t('admin.dataRequests.field.handledBy')}</dt>
            <dd>{r.handled_by_name ?? '—'}</dd>
            {r.type === 'deletion' ? (
              <>
                <dt>{t('admin.dataRequests.field.erasure')}</dt>
                <dd>
                  {erasureDone
                    ? t('admin.dataRequests.erasureDone', { at: fmtDateTime(r.erasure_completed_at) })
                    : r.erasure_started_at
                      ? t('admin.dataRequests.erasureStarted', { at: fmtDateTime(r.erasure_started_at) })
                      : t('admin.dataRequests.erasureNotStarted')}
                </dd>
              </>
            ) : null}
            {closed ? (
              <>
                <dt>{t('admin.dataRequests.field.closed')}</dt>
                <dd>
                  {fmtDateTime(r.completed_at)}
                  {r.resolution_note ? <div className="portal-prewrap">{r.resolution_note}</div> : null}
                </dd>
              </>
            ) : null}
          </dl>
        </section>

        <section className="shell-card portal-pad" aria-labelledby="dr-subject">
          <h2 id="dr-subject" className="portal-h2">
            {t('admin.dataRequests.subjectTitle')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('admin.dataRequests.col.person')}</dt>
            <dd>
              {subjectHref ? (
                <Link href={subjectHref} className="sm-link">
                  {s.name || t('admin.candidates.noName')}
                </Link>
              ) : (
                s.name || '—'
              )}{' '}
              · {t(`admin.common.role.${s.role}`)}
            </dd>
            <dt>{t('admin.common.accountStatus')}</dt>
            <dd>
              <StatusBadge t={t} status={s.account_status} />
            </dd>
            <dt>{t('admin.candidates.field.mobile')}</dt>
            <dd>{s.mobile ?? '—'}</dd>
            <dt>{t('admin.dataRequests.field.email')}</dt>
            <dd>{s.email ?? '—'}</dd>
            <dt>{t('admin.dataRequests.field.holdings')}</dt>
            <dd>
              {t('admin.dataRequests.holdings', { applications: s.applications, files: s.files, payouts: s.open_payouts })}
            </dd>
            {s.company_member ? (
              <>
                <dt>{t('admin.dataRequests.field.employer')}</dt>
                <dd>{t('admin.dataRequests.employerNote')}</dd>
              </>
            ) : null}
          </dl>
        </section>
      </div>

      {!closed ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="dr-actions">
          <h2 id="dr-actions" className="portal-h2">
            {t('admin.dataRequests.actionsTitle')}
          </h2>
          <OpForm op="data_request_update" back={back} hidden={{ id }}>
            <ReasonField
              id="dr-note"
              label={t('admin.dataRequests.note')}
              helper={t('admin.dataRequests.noteHelp')}
              required={false}
            />
            <div className="portal-actions">
              {r.status === 'open' ? <ActionButton value="start" label={t('admin.dataRequests.start')} tone="primary" /> : null}
              {!verified ? (
                <>
                  <ActionButton value="verify_identity" label={t('admin.dataRequests.verifyIdentity')} tone="success" />
                  <ActionButton value="identity_failed" label={t('admin.dataRequests.identityFailed')} />
                </>
              ) : null}
              {r.status === 'in_progress' && verified && (r.type !== 'deletion' || erasureDone) ? (
                <ActionButton value="complete" label={t('admin.dataRequests.complete')} tone="success" />
              ) : null}
              <ActionButton value="reject" label={t('admin.dataRequests.reject')} tone="destructive" />
            </div>
          </OpForm>
          {r.type === 'deletion' && !erasureDone ? (
            <p className="portal-muted portal-gap">{t('admin.dataRequests.completeAfterErasure')}</p>
          ) : null}
        </section>
      ) : null}

      {r.type === 'export' && verified && r.status === 'in_progress' ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="dr-export">
          <h2 id="dr-export" className="portal-h2">
            {t('admin.dataRequests.exportTitle')}
          </h2>
          <p className="portal-muted">{t('admin.dataRequests.exportHelp')}</p>
          <form method="post" action="/api/v1/admin/data-requests/export">
            <input type="hidden" name="id" value={id} />
            <button type="submit" className="sm-btn sm-btn--secondary sm-btn--sm">
              {t('admin.dataRequests.download')}
            </button>
          </form>
        </section>
      ) : null}

      {r.type === 'deletion' && d.can_erase && !closed && !erasureDone ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="dr-erase">
          <h2 id="dr-erase" className="portal-h2">
            {t('admin.dataRequests.eraseTitle')}
          </h2>
          <p>{t('admin.dataRequests.eraseWhat')}</p>
          <p className="portal-muted">{t('admin.dataRequests.eraseKeeps')}</p>
          {erasable ? (
            <NavigatingForm action={eraseCandidate} className="portal-form sm-col portal-gap-sm">
              <input type="hidden" name="id" value={id} />
              <CheckField name="confirm" label={t('admin.dataRequests.eraseConfirm')} required />
              <div className="portal-form__actions">
                <button type="submit" className="sm-btn sm-btn--destructive sm-btn--sm">
                  {r.erasure_started_at ? t('admin.dataRequests.eraseResume') : t('admin.dataRequests.erase')}
                </button>
              </div>
            </NavigatingForm>
          ) : (
            <ul className="portal-history">
              {r.status !== 'in_progress' ? <li>{t('admin.dataRequests.eraseNeedsStart')}</li> : null}
              {!verified ? <li>{t('admin.dataRequests.eraseNeedsIdentity')}</li> : null}
              {s.open_payouts > 0 ? <li>{t('admin.dataRequests.eraseNeedsPayouts')}</li> : null}
            </ul>
          )}
        </section>
      ) : null}

      <section className="shell-card portal-pad portal-gap" aria-labelledby="dr-history">
        <h2 id="dr-history" className="portal-h2">
          {t('admin.dataRequests.historyTitle')}
        </h2>
        {d.history.length ? (
          <ul className="portal-history">
            {d.history.map((h, i) => (
              <li key={`${h.at}-${i}`}>
                <span className="portal-history__when">{fmtDateTime(h.at)}</span>
                <p>
                  <code>{h.action}</code>
                  {h.after?.note ? <span className="portal-prewrap"> — {h.after.note}</span> : null}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="portal-muted">{t('admin.dataRequests.noHistory')}</p>
        )}
      </section>

      <NotesSection t={t} notes={d.notes} targetType="data_request" targetId={id} back={back} />
    </>
  );
}
