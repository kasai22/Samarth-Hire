import Link from 'next/link';
import type { Metadata } from 'next';
import { APPLICATION_STATUSES } from '@samarth/shared';
import { getLocale, getTranslator } from '@/i18n/server';
import {
  APPLICANTS_PAGE_SIZE,
  APPLICATION_STATUS_BADGE,
  applicantsHref,
  hasActiveFilters,
  parseApplicantFilters,
} from '@/lib/applicants';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import { getApplicants, type Label } from '@/server/applicants';
import { can, requireCompany } from '@/server/employer';
import { getTaxonomy, labelOf } from '@/server/reference';
import { Icon } from '@/ui/Icon';
import { AccessDenied, Badge, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Applicants' };

/**
 * Applicant dashboard (brief §9). Lists only applications to the company's jobs that the caller's
 * role covers (database scope, D-95), with the profile the candidate shared when applying.
 */
export default async function ApplicantsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireCompany();
  const t = await getTranslator();
  if (!can(ctx, 'applications.view_assigned') && !can(ctx, 'applications.view_all')) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const f = parseApplicantFilters(await searchParams);
  const [list, education, experience, skills, locale] = await Promise.all([
    getApplicants(f),
    getTaxonomy('education'),
    getTaxonomy('experience_band'),
    getTaxonomy('skill'),
    getLocale(),
  ]);
  if (!list) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  const place = (l: Label | null) => (l ? (locale === 'te' && l.te ? l.te : l.en) : '—');
  const allCount = Object.values(list.counts).reduce((a, b) => a + (b ?? 0), 0);
  const pages = Math.max(1, Math.ceil(list.total / APPLICANTS_PAGE_SIZE));
  const filtered = hasActiveFilters(f);

  return (
    <>
      <PageHeader title={t('employer.applicants.title')}>
        <Link href="/interviews" className="sm-btn sm-btn--secondary">
          <Icon name="calendar" />
          {t('employer.interviews.title')}
        </Link>
      </PageHeader>
      <p className="portal-muted portal-gap">{t('employer.applicants.intro')}</p>

      <section className="shell-card" aria-labelledby="applicants-title">
        <h2 id="applicants-title" className="sm-visually-hidden">
          {t('employer.applicants.title')}
        </h2>
        <nav className="sm-tabs" aria-label={t('employer.applicants.filterByStatus')}>
          {(['all', ...APPLICATION_STATUSES] as const).map((s) => {
            const count = s === 'all' ? allCount : (list.counts[s] ?? 0);
            const selected = (s === 'all' && !f.status) || f.status === s;
            return (
              <Link
                key={s}
                href={applicantsHref({ ...f, status: s === 'all' ? undefined : s, page: 1 })}
                className="sm-tab"
                aria-selected={selected}
                aria-current={selected ? 'page' : undefined}
              >
                {s === 'all' ? t('employer.applicants.tabs.all') : t(`status.application.${s}`)}
                <span className="sm-tab__count">{fmtNumber(count)}</span>
              </Link>
            );
          })}
        </nav>

        <form className="portal-filters" action="/applicants" method="get" role="search">
          {f.status ? <input type="hidden" name="status" value={f.status} /> : null}
          <FilterSelect
            id="f-job"
            name="job"
            label={t('employer.applicants.filters.job')}
            any={t('employer.applicants.filters.anyJob')}
            value={f.job}
            options={list.jobs.map((j) => ({ value: j.id, label: j.title || t('employer.jobs.untitled') }))}
          />
          <FilterSelect
            id="f-edu"
            name="education"
            label={t('employer.applicants.filters.education')}
            any={t('employer.applicants.filters.any')}
            value={f.education}
            options={education}
          />
          <FilterSelect
            id="f-exp"
            name="experience"
            label={t('employer.applicants.filters.experience')}
            any={t('employer.applicants.filters.any')}
            value={f.experience}
            options={experience}
          />
          <FilterSelect
            id="f-skill"
            name="skill"
            label={t('employer.applicants.filters.skill')}
            any={t('employer.applicants.filters.any')}
            value={f.skill}
            options={skills}
          />
          <div className="sm-field">
            <label className="sm-field__label" htmlFor="f-from">
              {t('employer.applicants.filters.from')}
            </label>
            <input id="f-from" name="from" type="date" className="sm-input" defaultValue={f.from} />
          </div>
          <div className="sm-field">
            <label className="sm-field__label" htmlFor="f-to">
              {t('employer.applicants.filters.to')}
            </label>
            <input id="f-to" name="to" type="date" className="sm-input" defaultValue={f.to} />
          </div>
          <div className="sm-field">
            <label className="sm-field__label" htmlFor="f-q">
              {t('employer.applicants.filters.name')}
            </label>
            <input id="f-q" name="q" type="search" className="sm-input" defaultValue={f.q} maxLength={100} />
          </div>
          <span className="portal-actions">
            <button type="submit" className="sm-btn sm-btn--secondary">
              <Icon name="filter" />
              {t('employer.applicants.filters.apply')}
            </button>
            {filtered ? (
              <Link href="/applicants" className="sm-btn sm-btn--ghost">
                {t('employer.applicants.filters.clear')}
              </Link>
            ) : null}
          </span>
        </form>

        {list.items.length === 0 ? (
          <div className="portal-pad">
            <EmptyState
              icon="users"
              title={filtered ? t('employer.applicants.emptyFiltered') : t('employer.applicants.emptyTitle')}
              body={filtered ? t('employer.applicants.emptyFilteredBody') : t('employer.applicants.emptyBody')}
            />
          </div>
        ) : (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('employer.applicants.col.candidate')}</th>
                  <th scope="col">{t('employer.applicants.col.job')}</th>
                  <th scope="col">{t('employer.applicants.col.applied')}</th>
                  <th scope="col">{t('employer.applicants.col.education')}</th>
                  <th scope="col">{t('employer.applicants.col.experience')}</th>
                  <th scope="col">{t('employer.applicants.col.skills')}</th>
                  <th scope="col">{t('employer.applicants.col.status')}</th>
                  <th scope="col">{t('employer.applicants.col.cv')}</th>
                </tr>
              </thead>
              <tbody>
                {list.items.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link href={`/applicants/${a.id}`} className="sm-link">
                        {a.full_name || t('employer.applicants.unnamed')}
                      </Link>
                      <div className="sm-table__sub">
                        {[place(a.locality), a.viewed ? null : t('employer.applicants.new')].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td>{a.job_title || t('employer.jobs.untitled')}</td>
                    <td>{fmtDate(a.applied_at)}</td>
                    <td>{labelOf(education, a.education_code)}</td>
                    <td>
                      {labelOf(experience, a.experience_code)}
                      {a.experience_years != null ? (
                        <div className="sm-table__sub">{t('employer.applicants.years', { count: a.experience_years })}</div>
                      ) : null}
                    </td>
                    <td>{a.skill_codes.length ? a.skill_codes.map((c) => labelOf(skills, c)).join(', ') : '—'}</td>
                    <td>
                      <Badge tone={APPLICATION_STATUS_BADGE[a.status]}>{t(`status.application.${a.status}`)}</Badge>
                      {a.interview_at ? <div className="sm-table__sub">{fmtDateTime(a.interview_at)}</div> : null}
                    </td>
                    <td>{a.has_cv ? t('employer.applicants.cvYes') : t('employer.applicants.cvNo')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 ? (
          <nav className="portal-pad portal-spread" aria-label={t('employer.jobs.pagination')}>
            <span className="portal-muted">{t('employer.jobs.pageOf', { page: f.page, pages })}</span>
            <span className="portal-actions">
              {f.page > 1 ? (
                <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={applicantsHref({ ...f, page: f.page - 1 })}>
                  {t('employer.jobs.prev')}
                </Link>
              ) : null}
              {f.page < pages ? (
                <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={applicantsHref({ ...f, page: f.page + 1 })}>
                  {t('employer.jobs.next')}
                </Link>
              ) : null}
            </span>
          </nav>
        ) : null}
      </section>
    </>
  );
}

function FilterSelect({
  id,
  name,
  label,
  any,
  value,
  options,
}: {
  id: string;
  name: string;
  label: string;
  any: string;
  value: string | undefined;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="sm-field">
      <label className="sm-field__label" htmlFor={id}>
        {label}
      </label>
      <div className="sm-select-wrap">
        <select id={id} name={name} className="sm-select" defaultValue={value ?? ''}>
          <option value="">{any}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </div>
    </div>
  );
}
