'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SubmitButton, useFormValues } from '@/ui/form';
import { useActionNavigation } from '@/ui/useActionNavigation';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

function CodeForm({
  action,
  factorId,
  carry,
  submitLabel,
}: {
  action: Action;
  factorId: string;
  carry?: { qr: string; secret: string };
  submitLabel: string;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err } = useFormValues(state);
  // A verified code answers with the console home (/).
  useActionNavigation(state);
  return (
    <form action={formAction} className="sm-col" noValidate>
      <FormAlert state={state.status === 'error' && state.error ? state : IDLE} />
      <input type="hidden" name="factorId" value={factorId} />
      {carry ? (
        <>
          <input type="hidden" name="qr" value={carry.qr} />
          <input type="hidden" name="secret" value={carry.secret} />
        </>
      ) : null}
      <Field
        name="code"
        label={t('admin.mfa.codeLabel')}
        helper={t('admin.mfa.codeHelper')}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        required
        error={err('code')}
      />
      <SubmitButton>{submitLabel}</SubmitButton>
    </form>
  );
}

/** Code challenge for an admin who already has an authenticator (every sign-in). */
export function MfaChallenge({ action, factorId }: { action: Action; factorId: string }) {
  const t = useTranslations();
  return <CodeForm action={action} factorId={factorId} submitLabel={t('admin.mfa.verify')} />;
}

/** First sign-in: create a TOTP factor, scan the QR code, confirm with a code. */
export function MfaEnroll({ enroll, verify }: { enroll: (prev: FormState) => Promise<FormState>; verify: Action }) {
  const t = useTranslations();
  const [state, start] = useActionState(enroll, IDLE);
  // An account that already has an authenticator is sent back to /mfa for the code challenge.
  useActionNavigation(state);
  const data = state.status === 'success' ? state.data : undefined;
  if (!data?.factorId) {
    return (
      <form action={start} className="sm-col">
        <FormAlert state={state} />
        <ol className="portal-steps">
          <li>{t('admin.mfa.step1')}</li>
          <li>{t('admin.mfa.step2')}</li>
          <li>{t('admin.mfa.step3')}</li>
        </ol>
        <SubmitButton>{t('admin.mfa.start')}</SubmitButton>
      </form>
    );
  }
  return (
    <div className="sm-col">
      {/* eslint-disable-next-line @next/next/no-img-element -- data: URL SVG from Supabase Auth */}
      <img className="portal-qr" src={data.qr} alt={t('admin.mfa.qrAlt')} width={200} height={200} />
      <p className="portal-muted">
        {t('admin.mfa.manual')} <code className="portal-code">{data.secret}</code>
      </p>
      <CodeForm
        action={verify}
        factorId={data.factorId}
        carry={{ qr: data.qr ?? '', secret: data.secret ?? '' }}
        submitLabel={t('admin.mfa.confirm')}
      />
    </div>
  );
}
