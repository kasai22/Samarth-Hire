'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SubmitButton, useFormValues } from '@/ui/form';

/** One email field + submit: resend confirmation, forgot password. */
export function EmailOnlyForm({
  action,
  submitLabel,
  surface,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  submitLabel: string;
  surface?: 'app' | 'admin';
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err } = useFormValues(state);
  return (
    <form action={formAction} className="sm-col" noValidate>
      <FormAlert state={state} />
      {surface ? <input type="hidden" name="surface" value={surface} /> : null}
      <Field
        name="email"
        type="email"
        label={t('auth.fields.email')}
        autoComplete="email"
        inputMode="email"
        error={err('email')}
        required
      />
      <SubmitButton>{submitLabel}</SubmitButton>
    </form>
  );
}
