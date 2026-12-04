import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { formatSalaryRange } from '@samarth/shared';
import { getLocale, getTranslator } from '@/i18n/server';
import { APPLICATION_STATUS_BADGE, cvNotice, isUuid, statusChoices } from '@/lib/applicants';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { addApplicationNote, cancelInterview, changeApplicationStatus, saveInterview } from '@/features/applicants/actions';
import { CancelInterviewForm, InterviewForm, NoteForm, StatusForm } from '@/features/applicants/ApplicantForms';
import { getApplication, type Label } from '@/server/applicants';
import { requireCompany } from '@/server/employer';
import { getTaxonomy, labelOf } from '@/server/reference';
import { Icon } from '@/ui/Icon';
import { Badge, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Applicant' };

/**
 * Candidate detail (brief §9). Shown only when the candidate applied to one of the company's jobs
 * that the caller's role covers; otherwise 404. The profile is the snapshot the candidate agreed to
 * share when applying (D-12), never their live account.
 */
export default async function ApplicantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cv?: string }>;
}) {
  await requireCompany();
  const t = await getTranslator();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!isUuid(id)) notFound();
  const d = await getApplication(id);
  if (d === 'error') return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  if (!d) notFound();
  const [education, streams, experience, skills, shifts, employmentTypes, availability, locale] = await Promise.all([
    getTaxonomy('education'),
    getTaxonomy('education_stream'),
    getTaxonomy('experience_band'),
    getTaxonomy('skill'),
    getTaxonomy('shift'),
    getTaxonomy('employment_type'),
    getTaxonomy('availability'),
    getLocale(),
  ]);
  const { application: a, candidate: c, can } = d;
  const name = c.full_name || t('employer.applicants.unnamed');
  const place = (l: Label | null) => (l ? (locale === 'te' && l.te ? l.te : l.en) : null);
  const list = (opts: { value: string; label: string }[], codes: string[] | null | undefined) =>
    codes?.length ? codes.map((x) => labelOf(opts, x)).join(', ') : null;
  const otherSkills = Array.isArray(c.skills_other) ? c.skills_other.join(', ') : c.skills_other;
  const salary =
    c.salary_undisclosed || (c.expected_salary_min == null && c.expected_salary_max == null)
      ? null
      : `${formatSalaryRange(c.expected_salary_min, c.expected_salary_max)}${
          c.salary_period ? ` ${t(`employer.jobs.perPeriod.${c.salary_period as 'month'}`)}` : ''
        }`;
  const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ') || '—';

  const profile: [string, ReactNode][] = [
    [
      t('employer.applicants.profile.mobile'),
      c.mobile_e164 ? (
        <>
          <a className="sm-link" href={`tel:${c.mobile_e164}`}>
            {c.mobile_e164}
          </a>{' '}
          <span className="portal-muted">({t('employer.applicants.profile.verified')})</span>
        </>
      ) : (
        '—'
      ),
    ],
    [t('employer.applicants.profile.location'), join(place(c.locality), c.pincode)],
    [
      t('employer.applicants.profile.education'),
      join(
        c.education_code ? labelOf(education, c.education_code) : null,
        c.education_stream_code ? labelOf(streams, c.education_stream_code) : null,
        c.institution_name,
      ),
    ],
    [
      t('employer.applicants.profile.experience'),
      join(
        c.experience_code ? labelOf(experience, c.experience_code) : null,
        c.experience_years != null ? t('employer.applicants.years', { count: c.experience_years }) : null,
      ),
    ],
    [t('employer.applicants.profile.previousJob'), join(c.previous_job_title, place(c.previous_sector))],
    [t('employer.applicants.profile.skills'), join(list(skills, c.skill_codes), otherSkills)],
  ];
  const preferences: [string, ReactNode][] = [
    [t('employer.applicants.profile.preferredRole'), c.preferred_role || '—'],
    [
      t('employer.applicants.profile.preferredCategories'),
      c.preferred_categories.length ? c.preferred_categories.map((x) => place(x)).join(', ') : '—',
    ],
    [t('employer.applicants.profile.employmentTypes'), list(employmentTypes, c.employment_type_codes) ?? '—'],
    [t('employer.applicants.profile.shifts'), list(shifts, c.shift_codes) ?? '—'],
    [
      t('employer.applicants.profile.availability'),
      join(
        c.availability_code ? labelOf(availability, c.availability_code) : null,
        c.available_from ? t('employer.applicants.profile.from', { date: fmtDate(c.available_from) }) : null,
      ),
    ],
    [t('employer.applicants.profile.expectedPay'), salary ?? t('employer.applicants.profile.payNotShared')],
  ];
  const active = d.interviews.find((i) => i.status === 'scheduled' || i.status === 'rescheduled');
  const upcoming = active && new Date(active.starts_at) > new Date() ? active : undefined;
  const terminal = a.status === 'selected' || a.status === 'rejected';
  const choices = statusChoices(a.status, can.correct);
  const notice = cvNotice(sp.cv);

  return (
    <>
      <PageHeader title={name}>
        <Badge tone={APPLICATION_STATUS_BADGE[a.status]}>{t(`status.application.${a.status}`)}</Badge>
      </PageHeader>
      <p className="portal-gap">
        <Link href={`/applicants?job=${d.job.id}`} className="sm-link">
          {t('employer.applicants.backToList')}
        </Link>
      </p>
      {notice ? (
        <div className="sm-banner sm-banner--danger portal-gap" role="alert">
          <Icon name="alert-triangle" />
          <div className="sm-banner__body">{t(`employer.applicants.cvNotice.${notice}`)}</div>
        </div>
      ) : null}

      <div className="sm-banner sm-banner--info portal-gap" role="note">
        <Icon name="shield-check" />
        <div className="sm-banner__body">
          {t('employer.applicants.consent', {
            name,
            job: d.job.title || t('employer.jobs.untitled'),
            date: fmtDate(a.applied_at),
          })}
          {d.sharing_notice_version ? ` ${t('employer.applicants.consentVersion', { version: d.sharing_notice_version })}` : ''}
        </div>
      </div>

      <div className="portal-grid-2">
        <div className="portal-stack">
          <section className="shell-card portal-pad" aria-labelledby="profile-title">
            <h2 id="profile-title" className="portal-h2">
              {t('employer.applicants.profile.title')}
            </h2>
            <Rows rows={profile} />
            <h3 className="portal-h3">{t('employer.applicants.profile.preferencesTitle')}</h3>
            <Rows rows={preferences} />
          </section>

          <section className="shell-card portal-pad" aria-labelledby="cv-title">
            <h2 id="cv-title" className="portal-h2">
              {t('employer.applicants.cv.title')}
            </h2>
            {!d.cv ? (
              <p className="portal-muted">{t('employer.applicants.cv.none')}</p>
            ) : !d.cv.available ? (
              <p className="portal-muted">{t('employer.applicants.cvNotice.cv_unavailable')}</p>
            ) : (
              <form method="post" action="/api/v1/files/cv" className="sm-col portal-gap-sm">
                <input type="hidden" name="applicationId" value={a.id} />
                <p>
                  <Icon name="file" /> {d.cv.name}
                </p>
                <div>
                  <button type="submit" className="sm-btn sm-btn--secondary sm-btn--sm">
                    <Icon name="download" />
                    {t('employer.applicants.cv.download')}
                  </button>
                </div>
                <p className="portal-muted">{t('employer.applicants.cv.logged')}</p>
              </form>
            )}
          </section>

          <section className="shell-card portal-pad" aria-labelledby="application-title">
            <h2 id="application-title" className="portal-h2">
              {t('employer.applicants.applicationTitle')}
            </h2>
            <dl className="portal-dl">
              <dt>{t('employer.applicants.col.job')}</dt>
              <dd>
                <Link href={`/jobs/${d.job.id}`} className="sm-link">
                  {d.job.title || t('employer.jobs.untitled')}
                </Link>
                {place(d.job.locality) ? <span className="portal-muted"> · {place(d.job.locality)}</span> : null}
              </dd>
              <dt>{t('employer.applicants.col.applied')}</dt>
              <dd>{fmtDateTime(a.applied_at)}</dd>
              <dt>{t('employer.applicants.lastChange')}</dt>
              <dd>{fmtDateTime(a.status_changed_at)}</dd>
            </dl>
            {d.other_applications.length ? (
              <>
                <h3 className="portal-h3">{t('employer.applicants.otherApplications')}</h3>
                <ul className="portal-history">
                  {d.other_applications.map((o) => (
                    <li key={o.id}>
                      <Link href={`/applicants/${o.id}`} className="sm-link">
                        {o.job_title || t('employer.jobs.untitled')}
                      </Link>{' '}
                      <Badge tone={APPLICATION_STATUS_BADGE[o.status]}>{t(`status.application.${o.status}`)}</Badge>
                      <span className="portal-history__when">{fmtDate(o.applied_at)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        </div>

        <div className="portal-stack">
          <section className="shell-card portal-pad" aria-labelledby="pipeline-title">
            <h2 id="pipeline-title" className="portal-h2">
              {t('employer.applicants.status.title')}
            </h2>
            <p>
              <Badge tone={APPLICATION_STATUS_BADGE[a.status]}>{t(`status.application.${a.status}`)}</Badge>
            </p>
            {can.manage ? (
              <>
                <StatusForm
                  action={changeApplicationStatus}
                  applicationId={a.id}
                  standard={choices.standard}
                  corrections={choices.corrections}
                  windowDays={d.correction_window_days}
                />
                {terminal && !choices.corrections.length ? (
                  <p className="portal-muted">{t('employer.applicants.status.final')}</p>
                ) : null}
                {!terminal ? <p className="portal-muted">{t('employer.applicants.status.interviewHint')}</p> : null}
              </>
            ) : (
              <p className="portal-muted">{t('employer.applicants.status.readOnly')}</p>
            )}
          </section>

          <section className="shell-card portal-pad" aria-labelledby="interviews-title">
            <h2 id="interviews-title" className="portal-h2">
              {t('employer.interviews.title')}
            </h2>
            {d.interviews.length === 0 ? <p className="portal-muted">{t('employer.interviews.none')}</p> : null}
            <ul className="portal-history">
              {d.interviews.map((i) => (
                <li key={i.id}>
                  <strong>{fmtDateTime(i.starts_at)}</strong> · {t(`employer.interviews.kind.${i.kind}`)} ·{' '}
                  {t('employer.interviews.minutes', { count: i.duration_minutes })} ·{' '}
                  <span>{t(`employer.interviews.status.${i.status}`)}</span>
                  {i.location ? <div>{i.location}</div> : null}
                  {i.instructions ? <div className="portal-prewrap">{i.instructions}</div> : null}
                  {i.notes ? (
                    <div className="portal-muted portal-prewrap">
                      {t('employer.interviews.internalNote')}: {i.notes}
                    </div>
                  ) : null}
                  {i.cancel_reason ? (
                    <div className="portal-muted">
                      {t('employer.interviews.cancelledBecause', {
                        reason:
                          i.cancel_reason === 'application_status_changed'
                            ? t('employer.interviews.closedWithApplication')
                            : i.cancel_reason,
                      })}
                    </div>
                  ) : null}
                  {can.interviews && upcoming?.id === i.id ? (
                    <div className="portal-actions portal-gap-sm">
                      <details className="portal-confirm">
                        <summary className="sm-btn sm-btn--secondary sm-btn--sm">{t('employer.interviews.reschedule')}</summary>
                        <div className="portal-confirm__body">
                          <InterviewForm action={saveInterview} applicationId={a.id} interview={i} />
                        </div>
                      </details>
                      <details className="portal-confirm">
                        <summary className="sm-btn sm-btn--ghost sm-btn--sm">{t('employer.interviews.cancel')}</summary>
                        <div className="portal-confirm__body">
                          <p className="portal-muted">{t('employer.interviews.cancelBody')}</p>
                          <CancelInterviewForm action={cancelInterview} applicationId={a.id} interviewId={i.id} />
                        </div>
                      </details>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            {can.interviews && !terminal && !upcoming ? (
              <details className="portal-confirm">
                <summary className="sm-btn sm-btn--primary sm-btn--sm">
                  <Icon name="calendar" />
                  {t('employer.interviews.schedule')}
                </summary>
                <div className="portal-confirm__body">
                  <p className="portal-muted">{t('employer.interviews.scheduleBody')}</p>
                  <InterviewForm action={saveInterview} applicationId={a.id} />
                </div>
              </details>
            ) : null}
          </section>

          <section className="shell-card portal-pad" aria-labelledby="notes-title">
            <h2 id="notes-title" className="portal-h2">
              {t('employer.applicants.notes.title')}
            </h2>
            <p className="portal-muted">{t('employer.applicants.notes.private')}</p>
            {can.notes ? <NoteForm action={addApplicationNote} applicationId={a.id} /> : null}
            {d.notes.length === 0 ? (
              <p className="portal-muted">{t('employer.applicants.notes.none')}</p>
            ) : (
              <ul className="portal-history">
                {d.notes.map((n) => (
                  <li key={n.id}>
                    <div className="portal-prewrap">{n.body}</div>
                    <span className="portal-history__when">
                      {n.author ?? t('employer.applicants.teamMember')} · {fmtDateTime(n.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="shell-card portal-pad" aria-labelledby="history-title">
            <h2 id="history-title" className="portal-h2">
              {t('employer.applicants.history.title')}
            </h2>
            <ul className="portal-history">
              {d.history.map((h, idx) => (
                <li key={`${h.at}-${idx}`}>
                  {h.from
                    ? t('employer.applicants.history.moved', {
                        from: t(`status.application.${h.from}`),
                        to: t(`status.application.${h.to}`),
                      })
                    : t('employer.applicants.history.applied')}
                  {h.correction ? <strong> · {t('employer.applicants.history.correction')}</strong> : null}
                  {h.note ? <div className="portal-muted portal-prewrap">{h.note}</div> : null}
                  <span className="portal-history__when">
                    {h.actor_kind === 'candidate'
                      ? t('employer.applicants.history.byCandidate')
                      : h.actor_kind === 'employer'
                        ? (h.actor ?? t('employer.applicants.teamMember'))
                        : t('employer.applicants.history.bySamarth')}{' '}
                    · {fmtDateTime(h.at)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="portal-dl">
      {rows.map(([k, v]) => (
        <Fragment key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
