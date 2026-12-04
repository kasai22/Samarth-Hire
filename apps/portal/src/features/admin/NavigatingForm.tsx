'use client';

import { useActionState, type ReactNode } from 'react';
import { IDLE, type FormState } from '@/lib/forms';
import { useActionNavigation } from '@/ui/useActionNavigation';

/**
 * A plain admin form whose server action answers with a page to show next
 * ({ status: 'redirect' }), e.g. /rewards?done=approve. The browser navigates there itself.
 */
export function NavigatingForm({
  action,
  className,
  children,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  className?: string;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, IDLE);
  const leaving = useActionNavigation(state);
  return (
    <form action={formAction} className={className} aria-busy={pending || leaving}>
      {children}
    </form>
  );
}
