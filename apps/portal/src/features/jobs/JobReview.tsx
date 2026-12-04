import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { latestDecision, REVISION_STATUS_BADGE, type JobRevisions } from '@/lib/job-revisions';
import { ChangesTable, changeResolver, fieldName } from '@/features/jobs/ChangesTable';
import type { JobFormOptions } from '@/features/jobs/JobForm';
import { withdrawJobRevision } from '@/features/jobs/actions';
import { JobCommand } from '@/features/jobs/JobActions';
import { Badge } from '@/ui/States';

/** Employer view of an edit waiting for review, the last decision, and the edit history (D-98). */
export async function JobReviewPanel({
  jobId,
  revisions,
  options,
}: {
  jobId: string;
  revisions: JobRevisions;
  options: JobFormOptions;
}) {
  const t = await getTranslator();
  const resolve = changeResolver(options);
  const { open } = revisions;
  const decision = latestDecision(revisions);
  return (
    <>
      {open ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="review-title">
          <div className="portal-section-head">
            <h2 id="review-title" className="portal-h2">
              {t('employer.jobs.review.openTitle')}
            </h2>
            <Badge tone={REVISION_STATUS_BADGE[open.status]}>
              {t(`employer.jobs.review.status.${open.status}`)}
            </Badge>
          </div>
          <p>{t('employer.jobs.review.openBody')}</p>
          {open.paused_listing ? (
            <p className="portal-muted">{t('employer.jobs.review.pausedBody')}</p>
          ) : null}
          {open.status === 'clarification_requested' && open.clarification_note ? (
            <div className="sm-banner sm-banner--warning portal-gap" role="note">
              <div className="sm-banner__body">
                <strong>{t('employer.jobs.review.clarificationTitle')}</strong>{' '}
                {open.clarification_note}
                <div>{t('employer.jobs.review.clarificationHelp')}</div>
              </div>
            </div>
          ) : null}
          <p className="portal-muted">
            {t('employer.jobs.review.submittedBy', {
              name: open.submitted_by_name ?? '—',
              at: fmtDateTime(open.submitted_at),
            })}
          </p>
          <ChangesTable revision={open} resolve={resolve} />
          {revisions.can_withdraw ? (
            <div className="portal-actions portal-gap">
              <JobCommand
                action={withdrawJobRevision}
                jobId={jobId}
                label={t('employer.jobs.review.withdraw')}
                confirm={t('employer.jobs.review.withdrawConfirm')}
              />
            </div>
          ) : null}
        </section>
      ) : null}

      {decision?.status === 'rejected' ? (
        <div className="sm-banner sm-banner--danger portal-gap" role="note">
          <div className="sm-banner__body">
            <strong>{t('employer.jobs.review.rejectedTitle')}</strong>{' '}
            {t('employer.jobs.review.rejectedBody', { reason: decision.review_reason ?? '—' })}
          </div>
        </div>
      ) : null}

      {revisions.history.length ? (
        <details className="shell-card portal-pad portal-gap">
          <summary className="portal-h3">{t('employer.jobs.review.historyTitle')}</summary>
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('billing.col.date')}</th>
                  <th scope="col">{t('employer.jobs.review.col.kind')}</th>
                  <th scope="col">{t('employer.jobs.review.col.fields')}</th>
                  <th scope="col">{t('billing.col.status')}</th>
                </tr>
              </thead>
              <tbody>
                {revisions.history.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {fmtDateTime(r.submitted_at)}
                      <div className="sm-table__sub">{r.submitted_by_name ?? '—'}</div>
                    </td>
                    <td>{t(`employer.jobs.review.kind.${r.classification}`)}</td>
                    <td>{r.fields.map((f) => fieldName(t, f)).join(', ')}</td>
                    <td>
                      <Badge tone={REVISION_STATUS_BADGE[r.status]}>
                        {t(`employer.jobs.review.status.${r.status}`)}
                      </Badge>
                      {r.review_reason ? (
                        <div className="sm-table__sub">{r.review_reason}</div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </>
  );
}
