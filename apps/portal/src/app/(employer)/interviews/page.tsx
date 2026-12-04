import Link from 'next/link';
import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { InterviewTable } from '@/features/applicants/InterviewTable';
import { getInterviews } from '@/server/applicants';
import { can, requireCompany } from '@/server/employer';
import { AccessDenied, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Interviews' };

/** Upcoming and past interviews for applicants the caller may see (D-85, D-95). */
export default async function InterviewsPage({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const ctx = await requireCompany();
  const t = await getTranslator();
  if (!can(ctx, 'applications.view_assigned') && !can(ctx, 'applications.view_all')) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const scope = (await searchParams).scope === 'past' ? 'past' : 'upcoming';
  const items = await getInterviews(scope, 100);
  if (!items) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  return (
    <>
      <PageHeader title={t('employer.interviews.title')} />
      <p className="portal-gap">
        <Link href="/applicants" className="sm-link">
          {t('employer.applicants.backToAll')}
        </Link>
      </p>
      <section className="shell-card" aria-labelledby="interviews-title">
        <h2 id="interviews-title" className="sm-visually-hidden">
          {t('employer.interviews.title')}
        </h2>
        <nav className="sm-tabs" aria-label={t('employer.interviews.title')}>
          {(['upcoming', 'past'] as const).map((s) => (
            <Link
              key={s}
              href={s === 'upcoming' ? '/interviews' : '/interviews?scope=past'}
              className="sm-tab"
              aria-selected={scope === s}
              aria-current={scope === s ? 'page' : undefined}
            >
              {t(`employer.interviews.tabs.${s}`)}
            </Link>
          ))}
        </nav>
        {items.length === 0 ? (
          <div className="portal-pad">
            <EmptyState
              icon="calendar"
              title={scope === 'past' ? t('employer.interviews.emptyPast') : t('employer.interviews.emptyUpcoming')}
              body={t('employer.interviews.emptyBody')}
            />
          </div>
        ) : (
          <InterviewTable items={items} showStatus={scope === 'past'} />
        )}
      </section>
    </>
  );
}
