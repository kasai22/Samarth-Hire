'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { FormAlert, SubmitButton, TextareaField, useFormValues } from '@/ui/form';
import { useActionNavigation } from '@/ui/useActionNavigation';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** Approve, reject (reason required) or ask the employer to clarify (note required). D-98. */
export function JobEditReviewForm({ action, revisionId }: { action: Action; revisionId: string }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  useActionNavigation(state); // expired session or MFA: /login or /mfa
  if (state.status === 'success') return <FormAlert state={state} />;
  const chosen = val('decision', 'approve');
  return (
    <form action={formAction} className="portal-form sm-col portal-gap-sm">
      <input type="hidden" name="revisionId" value={revisionId} />
      <FormAlert state={state} />
      <fieldset className="sm-fieldset">
        <legend className="portal-form__legend">{t('admin.jobEdits.decisionLegend')}</legend>
        <div className="sm-col portal-gap-sm">
          {(['approve', 'reject', 'clarify'] as const).map((d) => (
            <label key={d} className="sm-check portal-plan">
              <input type="radio" name="decision" value={d} defaultChecked={chosen === d} />
              <span>
                <strong>{t(`admin.jobEdits.decision.${d}`)}</strong>
                <span className="sm-field__helper">{t(`admin.jobEdits.decisionHelp.${d}`)}</span>
              </span>
            </label>
          ))}
        </div>
        {err('decision') ? (
          <p className="sm-field__error">{t(err('decision') as 'validation.required')}</p>
        ) : null}
      </fieldset>
      <TextareaField
        name="reason"
        label={t('admin.jobEdits.reason')}
        helper={t('admin.jobEdits.reasonHelper')}
        defaultValue={val('reason', '')}
        error={err('reason')}
        maxLength={1000}
      />
      <div className="portal-form__actions">
        <SubmitButton>{t('admin.jobEdits.submit')}</SubmitButton>
      </div>
    </form>
  );
}
