'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SubmitButton, useFormValues } from '@/ui/form';
import { useActionNavigation } from '@/ui/useActionNavigation';

/** Email + password sign-in, shared by the employer portal and the admin console. */
export function LoginForm({
  action,
  next,
  initialError,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  next?: string;
  initialError?: string;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(
    action,
    initialError ? ({ status: 'error', error: initialError } as FormState) : IDLE,
  );
  const { val } = useFormValues(state);
  // The admin sign-in answers with the next page (/mfa) instead of a server redirect.
  useActionNavigation(state);
  return (
    <form action={formAction} className="sm-col" noValidate>
      <FormAlert state={state} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field
        name="email"
        type="email"
        label={t('auth.fields.email')}
        autoComplete="email"
        inputMode="email"
        defaultValue={val('email')}
        required
      />
      <Field
        name="password"
        type="password"
        label={t('auth.fields.password')}
        autoComplete="current-password"
        required
      />
      <SubmitButton size="lg">{t('common.actions.signIn')}</SubmitButton>
    </form>
  );
}
