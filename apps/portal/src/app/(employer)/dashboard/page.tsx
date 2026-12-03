import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { EmptyState, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function EmployerDashboard() {
  const t = await getTranslator();
  return (
    <>
      <PageHeader title={t('employer.dashboard.title')} />
      <EmptyState
        icon="briefcase"
        tone="gold"
        title={t('employer.dashboard.emptyTitle')}
        body={t('employer.dashboard.emptyBody')}
      />
    </>
  );
}
