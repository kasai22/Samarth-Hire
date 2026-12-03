import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { ComingSoonCard, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Candidate database' };

// EMPLOYER-017 / BRL-10: informational only. No search, preview, purchase, export or contact
// unlock exists anywhere in the MVP — not here, not in the API, not in the database.
export default async function CandidateDatabasePage() {
  const t = await getTranslator();
  return (
    <>
      <PageHeader title={t('employer.candidateDatabase.title')} />
      <ComingSoonCard
        title={t('employer.candidateDatabase.soonTitle')}
        body={t('employer.candidateDatabase.soonBody')}
        badge={t('employer.nav.soon')}
      />
    </>
  );
}
