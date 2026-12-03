import { notFound } from 'next/navigation';
import { roleHasPermission } from '@samarth/shared';
import { requireAdmin } from '@/server/auth';
import { getTranslator } from '@/i18n/server';
import { ADMIN_NAV, ADMIN_SECTIONS, adminSectionPermission, type AdminSection } from '@/lib/nav';
import { EmptyState, PageHeader } from '@/ui/States';

// Placeholder for admin sections built in slice S9. Unknown sections, and sections the admin's
// role does not permit, are 404s (no hint that a restricted page exists).
export default async function AdminSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!ADMIN_SECTIONS.includes(section as AdminSection)) notFound();
  const admin = await requireAdmin();
  if (!roleHasPermission(admin.adminRole, adminSectionPermission(section as AdminSection)))
    notFound();
  const t = await getTranslator();
  const item = ADMIN_NAV.find((i) => i.href === `/${section}`)!;
  const title = t(item.labelKey as never);
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon={item.icon} title={title} body={t('shell.comingInSlice')} />
    </>
  );
}
