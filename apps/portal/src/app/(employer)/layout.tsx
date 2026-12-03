import { requireEmployer } from '@/server/auth';
import { getTranslator } from '@/i18n/server';
import { CANDIDATE_DATABASE_HREF, EMPLOYER_NAV } from '@/lib/nav';
import { SideNav, type NavEntry } from '@/ui/SideNav';
import { SignOutButton } from '@/ui/SignOutButton';

// Every employer page requires a signed-in, active employer (checked on the server per request;
// the database applies the same rules through RLS).
export default async function EmployerLayout({ children }: { children: React.ReactNode }) {
  await requireEmployer();
  const t = await getTranslator();
  const entries: NavEntry[] = [
    ...EMPLOYER_NAV.main.map((i) => ({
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
    ...EMPLOYER_NAV.account.map((i) => ({
      type: 'link' as const,
      href: i.href,
      label: t(i.labelKey as never),
      icon: i.icon,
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
        {children}
      </main>
    </div>
  );
}
