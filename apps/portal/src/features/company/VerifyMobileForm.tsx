'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SubmitButton, useFormValues } from '@/ui/form';

/** Two steps: send an OTP to the mobile (Supabase phone change), then confirm it. */
export function VerifyMobileForm({
  send,
  verify,
  defaultMobile,
}: {
  send: (prev: FormState, form: FormData) => Promise<FormState>;
  verify: (prev: FormState, form: FormData) => Promise<FormState>;
  defaultMobile?: string;
}) {
  const t = useTranslations();
  const [sent, sendAction] = useActionState(send, IDLE);
  const [checked, verifyAction] = useActionState(verify, IDLE);
  const sendVals = useFormValues(sent);
  const verifyVals = useFormValues(checked);
  const phone =
    sent.status === 'success' ? sent.data?.phone : checked.status === 'error' ? checked.values?.phone : undefined;

  if (!phone) {
    return (
      <form action={sendAction} className="sm-col" noValidate>
        <FormAlert state={sent} />
        <Field
          name="mobile"
          type="tel"
          inputMode="tel"
          prefix="+91"
          label={t('auth.fields.mobile')}
          helper={t('employer.mobile.helper')}
          autoComplete="tel-national"
          maxLength={14}
          defaultValue={sendVals.val('mobile', defaultMobile?.replace(/^\+91/, ''))}
          error={sendVals.err('mobile')}
          required
        />
        <SubmitButton>{t('auth.phone.sendOtp')}</SubmitButton>
      </form>
    );
  }
  return (
    <form action={verifyAction} className="sm-col" noValidate>
      <FormAlert state={checked.status === 'idle' ? sent : checked} />
      <input type="hidden" name="phone" value={phone} />
      <p>{t('auth.otp.subtitle', { phone })}</p>
      <Field
        name="otp"
        label={t('auth.otp.label')}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        error={verifyVals.err('otp')}
        required
      />
      <SubmitButton>{t('auth.otp.verify')}</SubmitButton>
    </form>
  );
}
