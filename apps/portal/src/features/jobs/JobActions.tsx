'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { CLOSE_REASONS } from '@/lib/job-form';
import { FormAlert, SelectField, SubmitButton } from '@/ui/form';
import { Icon } from '@/ui/Icon';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** One lifecycle action (pause / resume) or a simple job command (duplicate / delete). */
export function JobCommand({
  action,
  jobId,
  command,
  label,
  confirm,
  variant = 'secondary',
}: {
  action: Action;
  jobId: string;
  command?: 'pause' | 'resume';
  label: string;
  confirm?: string;
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost';
}) {
  const [state, formAction] = useActionState(action, IDLE);
  const form = (
    <form action={formAction} className="sm-col portal-gap-sm">
      <input type="hidden" name="jobId" value={jobId} />
      {command ? <input type="hidden" name="action" value={command} /> : null}
      <FormAlert state={state} />
      {state.status === 'success' ? null : (
        <SubmitButton variant={variant} size="sm">
          {label}
        </SubmitButton>
      )}
    </form>
  );
  if (!confirm) return form;
  return (
    <details className="portal-confirm">
      <summary className="sm-btn sm-btn--ghost sm-btn--sm">{label}</summary>
      <div className="portal-confirm__body">
        <p className="portal-muted">{confirm}</p>
        {form}
      </div>
    </details>
  );
}

/** Close with a reason (filled, not needed, duplicate, other). */
export function CloseJobForm({ action, jobId }: { action: Action; jobId: string }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <details className="portal-confirm">
      <summary className="sm-btn sm-btn--ghost sm-btn--sm">{t('employer.jobs.actions.close')}</summary>
      <div className="portal-confirm__body">
        <p className="portal-muted">{t('employer.jobs.actions.closeConfirm')}</p>
        <form action={formAction} className="sm-col portal-gap-sm">
          <input type="hidden" name="jobId" value={jobId} />
          <input type="hidden" name="action" value="close" />
          <FormAlert state={state} />
          <SelectField
            name="reason"
            label={t('employer.jobs.actions.closeReason')}
            options={CLOSE_REASONS.map((r) => ({ value: r, label: t(`employer.jobs.closeReasons.${r}`) }))}
            defaultValue="filled"
          />
          {state.status === 'success' ? null : (
            <SubmitButton variant="destructive" size="sm">
              {t('employer.jobs.actions.close')}
            </SubmitButton>
          )}
        </form>
      </div>
    </details>
  );
}

/** Recruiters and hiring managers who work on this job (D-95). */
export function AssigneesForm({
  action,
  jobId,
  members,
  selected,
}: {
  action: Action;
  jobId: string;
  members: { user_id: string; full_name: string; role: string }[];
  selected: string[];
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  if (members.length === 0) return <p className="portal-muted">{t('employer.jobs.noAssignable')}</p>;
  return (
    <form action={formAction} className="sm-col portal-gap-sm">
      <input type="hidden" name="jobId" value={jobId} />
      <FormAlert state={state} />
      <fieldset className="sm-fieldset">
        <legend>{t('employer.jobs.assigneesLegend')}</legend>
        <div className="sm-col">
          {members.map((m) => (
            <label key={m.user_id} className="sm-check">
              <input type="checkbox" name="assignees" value={m.user_id} defaultChecked={selected.includes(m.user_id)} />
              <span className="sm-check__box">
                <Icon name="check" />
              </span>
              <span>
                {m.full_name} · {t(`employer.roles.${m.role as 'recruiter'}`)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <SubmitButton variant="secondary" size="sm">
        {t('employer.jobs.saveAssignees')}
      </SubmitButton>
    </form>
  );
}
