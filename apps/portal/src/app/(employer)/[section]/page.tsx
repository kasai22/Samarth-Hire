import { notFound } from 'next/navigation';
import { getTranslator } from '@/i18n/server';
import { EMPLOYER_NAV, EMPLOYER_SECTIONS, type EmployerSection } from '@/lib/nav';
import { EmptyState, PageHeader } from '@/ui/States';

// Placeholder for employer sections built in later slices (S5–S8). Unknown sections are 404s.
export default async function EmployerSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  if (!EMPLOYER_SECTIONS.includes(section as EmployerSection)) notFound();
  const t = await getTranslator();
  const item = [...EMPLOYER_NAV.main, ...EMPLOYER_NAV.account].find(
    (i) => i.href === `/${section}`,
  )!;
  const title = t(item.labelKey as never);
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon={item.icon} title={title} body={t('shell.comingInSlice')} />
    </>
  );
}
