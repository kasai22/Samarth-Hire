import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { activityKey } from '@/lib/team';
import { can, requireCompany } from '@/server/employer';
import { getActivity } from '@/server/team';
import { AccessDenied, EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Activity' };

/** Company activity log: team and verification events (activity.view; kept while suspended). */
export default async function ActivityPage() {
  const ctx = await requireCompany();
  const t = await getTranslator();
  if (!can(ctx, 'activity.view')) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const items = await getActivity();
  if (!items) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  const role = (r: string | null) => (r ? t(`employer.roles.${r as 'recruiter'}`) : '');
  return (
    <>
      <PageHeader title={t('employer.activity.title')} />
      <p className="portal-muted portal-gap">{t('employer.activity.intro')}</p>
      {items.length === 0 ? (
        <EmptyState icon="clock" title={t('employer.activity.emptyTitle')} body={t('employer.activity.emptyBody')} />
      ) : (
        <section className="shell-card portal-pad">
          <ol className="portal-history">
            {items.map((a, i) => (
              <li key={`${a.at}-${i}`}>
                <span className="portal-history__when">{fmtDateTime(a.at)}</span>
                <span>
                  {t(activityKey(a) as 'employer.activity.team.role_changed', {
                    actor: a.actor ?? (a.actor_kind === 'admin' ? t('employer.activity.samarthTeam') : t('employer.activity.someone')),
                    subject: a.subject ?? '',
                    from: a.kind === 'team' ? role(a.from) : (a.from ?? ''),
                    to: a.kind === 'team' ? role(a.to) : (a.to ?? ''),
                  })}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
