'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { FormAlert, SubmitButton, TextareaField, useFormValues } from '@/ui/form';
import { Icon } from '@/ui/Icon';

export function LogoForm({ action }: { action: (prev: FormState, form: FormData) => Promise<FormState> }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err } = useFormValues(state);
  const error = err('logo');
  return (
    <form action={formAction} className="sm-col" encType="multipart/form-data">
      <FormAlert state={state} />
      <div className="sm-field">
        <label className="sm-field__label" htmlFor="company-logo">
          {t('employer.company.logo')}
        </label>
        <input
          id="company-logo"
          className="sm-input"
          type="file"
          name="logo"
          accept="image/png,image/jpeg,image/webp"
          aria-invalid={error ? true : undefined}
          aria-describedby="company-logo-help"
        />
        {error ? (
          <span id="company-logo-help" className="sm-field__error" role="alert">
            <Icon name="alert-triangle" size="sm" />
            {t(error as never)}
          </span>
        ) : (
          <span id="company-logo-help" className="sm-field__helper">
            {t('employer.company.logoHelper')}
          </span>
        )}
      </div>
      <SubmitButton variant="secondary">{t('employer.company.uploadLogo')}</SubmitButton>
    </form>
  );
}

export function VerificationForm({
  action,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err } = useFormValues(state);
  if (state.status === 'success') return <FormAlert state={state} />;
  return (
    <form action={formAction} className="sm-col">
      <FormAlert state={state} />
      <TextareaField
        name="note"
        label={t('employer.verification.noteLabel')}
        helper={t('employer.verification.noteHelper')}
        maxLength={1000}
        rows={3}
        error={err('note')}
      />
      <SubmitButton>{t('employer.verification.submit')}</SubmitButton>
    </form>
  );
}
