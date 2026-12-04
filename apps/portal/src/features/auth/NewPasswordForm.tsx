'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SubmitButton, useFormValues } from '@/ui/form';

export function NewPasswordForm({
  action,
  continueHref,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  continueHref: string;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err } = useFormValues(state);
  if (state.status === 'success') {
    return (
      <div className="sm-col">
        <FormAlert state={state} />
        <Link className="sm-btn sm-btn--primary" href={continueHref}>
          {t('common.actions.continue')}
        </Link>
      </div>
    );
  }
  return (
    <form action={formAction} className="sm-col" noValidate>
      <FormAlert state={state} />
      <Field
        name="password"
        type="password"
        label={t('auth.fields.newPassword')}
        helper={t('auth.register.passwordHelper')}
        autoComplete="new-password"
        error={err('password')}
        required
      />
      <Field
        name="confirm"
        type="password"
        label={t('auth.fields.confirmPassword')}
        autoComplete="new-password"
        error={err('confirm')}
        required
      />
      <SubmitButton>{t('auth.reset.submit')}</SubmitButton>
    </form>
  );
}
