import { getTranslator } from '@/i18n/server';
import { EmptyState } from '@/ui/States';

export default async function NotFound() {
  const t = await getTranslator();
  return (
    <main id="main" className="shell-auth">
      <EmptyState
        icon="search"
        title={t('common.states.notFoundTitle')}
        body={t('common.states.notFoundBody')}
      />
    </main>
  );
}
