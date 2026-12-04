import { getAdminContext } from '@/server/admin';
import { getTranslator } from '@/i18n/server';
import { adminNavFor } from '@/lib/nav';
import { SideNav, type NavEntry } from '@/ui/SideNav';
import { SignOutButton } from '@/ui/SignOutButton';

// Admin console: active admin + MFA (aal2) session, admin host only (proxy). Navigation shows only
// what the admin's role permits; each page re-checks, and RLS enforces it again in the database.
export default async function AdminConsoleLayout({ children }: { children: React.ReactNode }) {
  // Live role and active flag from the database (a deactivated admin is signed out here).
  const admin = await getAdminContext();
  const t = await getTranslator();
  const items = adminNavFor(admin.role);
  const entries: NavEntry[] = [];
  for (const group of ['operate', 'configure'] as const) {
    const inGroup = items.filter((i) => i.group === group);
    if (inGroup.length === 0) continue;
    entries.push({
      type: 'group',
      label: t(group === 'operate' ? 'admin.nav.groupOperate' : 'admin.nav.groupConfigure'),
    });
    for (const i of inGroup) {
      entries.push({ type: 'link', href: i.href, label: t(i.labelKey as never), icon: i.icon });
    }
  }
  return (
    <div className="shell">
      <SideNav
        ariaLabel="Admin"
        brand={t('common.appName')}
        brandSuffix={t('admin.brandSuffix')}
        entries={entries}
        footer={<SignOutButton label={t('common.actions.signOut')} />}
      />
      <main id="main" className="shell-main">
        {children}
      </main>
    </div>
  );
}
