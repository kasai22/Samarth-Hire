'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { CheckboxField, Field, FormAlert, SubmitButton, useFormValues } from '@/ui/form';

export function RegisterForm({
  action,
  termsUrl,
  privacyUrl,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  termsUrl: string | null;
  privacyUrl: string | null;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  const doc = (url: string | null, label: string) =>
    url ? (
      <a className="sm-link" href={url} target="_blank" rel="noreferrer">
        {label}
      </a>
    ) : (
      label
    );
  return (
    <form action={formAction} className="sm-col" noValidate>
      <FormAlert state={state} />
      <Field
        name="fullName"
        label={t('auth.fields.fullName')}
        autoComplete="name"
        maxLength={80}
        defaultValue={val('fullName')}
        error={err('fullName')}
        required
      />
      <Field
        name="email"
        type="email"
        label={t('auth.fields.companyEmail')}
        helper={t('auth.register.emailHelper')}
        autoComplete="email"
        inputMode="email"
        defaultValue={val('email')}
        error={err('email')}
        required
      />
      <Field
        name="mobile"
        type="tel"
        label={t('auth.fields.mobile')}
        helper={t('auth.register.mobileHelper')}
        prefix="+91"
        autoComplete="tel-national"
        inputMode="tel"
        maxLength={14}
        defaultValue={val('mobile')}
        error={err('mobile')}
        required
      />
      <Field
        name="password"
        type="password"
        label={t('auth.fields.newPassword')}
        helper={t('auth.register.passwordHelper')}
        autoComplete="new-password"
        error={err('password')}
        required
      />
      <CheckboxField
        name="acceptTerms"
        error={err('acceptTerms')}
        required
        label={
          <>
            {t('auth.register.acceptPrefix')} {doc(termsUrl, t('auth.register.terms'))}{' '}
            {t('auth.register.and')} {doc(privacyUrl, t('auth.register.privacy'))}
          </>
        }
      />
      <SubmitButton size="lg">{t('auth.register.submit')}</SubmitButton>
    </form>
  );
}
