'use client';

import { useTranslations } from 'use-intl/react';
import { EmptyState } from '@/ui/States';

// Route-level error boundary. Shows a safe, localised message; details stay in server logs
// (error.digest links the two without exposing internals).
export default function RouteError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('common');
  return (
    <main id="main" className="shell-auth">
      <EmptyState
        icon="alert-triangle"
        tone="error"
        title={t('states.errorTitle')}
        body={t('states.errorBody')}
        action={
          <button type="button" className="sm-btn sm-btn--secondary sm-btn--lg" onClick={reset}>
            {t('actions.retry')}
          </button>
        }
      />
    </main>
  );
}
