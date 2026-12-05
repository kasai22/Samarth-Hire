import { getTranslator } from '@/i18n/server';
import { CANDIDATE_DATABASE_HREF, employerNavFor } from '@/lib/nav';
import { requireCompany } from '@/server/employer';
import { getUnreadCount } from '@/server/notifications';
import { SideNav, type NavEntry } from '@/ui/SideNav';
import { SignOutButton } from '@/ui/SignOutButton';

// Employer workspace: signed-in, active employer WITH an active company membership (onboarding
// first otherwise). Navigation follows the member's company permissions; every page and RPC
// re-checks, and RLS enforces the same rules in the database.
export default async function EmployerLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCompany();
  const [t, unread] = await Promise.all([getTranslator(), getUnreadCount()]);
  const nav = employerNavFor(ctx.permissions);
  const entries: NavEntry[] = [
    ...nav.main.map((i) => ({
      type: 'link' as const,
      href: i.href,
      label: t(i.labelKey as never),
      icon: i.icon,
    })),
    {
      type: 'soon',
      href: CANDIDATE_DATABASE_HREF,
      label: t('employer.nav.candidateDatabase'),
      soonLabel: t('employer.nav.soon'),
    },
    { type: 'group', label: t('employer.nav.account') },
    ...nav.account.map((i) => ({
      type: 'link' as const,
      href: i.href,
      label: t(i.labelKey as never),
      icon: i.icon,
      badge:
        i.href === '/notifications' ? { count: unread, label: t('employer.notifications.unreadCount', { count: unread }) } : undefined,
    })),
  ];
  return (
    <div className="shell">
      <SideNav
        ariaLabel="Employer"
        brand={t('common.appName')}
        brandSuffix={t('employer.brandSuffix')}
        entries={entries}
        footer={<SignOutButton label={t('common.actions.signOut')} />}
      />
      <main id="main" className="shell-main">
        <div className="portal-context">
          <span className="portal-context__company">{ctx.company.name}</span>
          {ctx.role ? (
            <span className="sm-tag sm-tag--outline">{t(`employer.roles.${ctx.role}`)}</span>
          ) : null}
        </div>
        {ctx.companySuspended ? (
          <div className="sm-banner sm-banner--danger portal-gap" role="alert">
            <div className="sm-banner__body">
              <strong>{t('employer.suspended.title')}</strong> {t('employer.suspended.body')}
            </div>
          </div>
        ) : null}
        {children}
      </main>
    </div>
  );
}
