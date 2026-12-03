import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { roleHasPermission } from '@samarth/shared';
import { requireAdmin } from '@/server/auth';
import { getTranslator } from '@/i18n/server';
import { EmptyState, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Admin overview' };

export default async function AdminOverviewPage() {
  const admin = await requireAdmin();
  if (!roleHasPermission(admin.adminRole, 'dashboard.view')) notFound();
  const t = await getTranslator();
  return (
    <>
      <PageHeader title={t('admin.dashboard.title')} />
      <EmptyState
        icon="bar-chart"
        title={t('admin.dashboard.title')}
        body={t('shell.comingInSlice')}
      />
    </>
  );
}
