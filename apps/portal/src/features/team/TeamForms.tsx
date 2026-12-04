'use client';

import { useActionState, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SelectField, SubmitButton, useFormValues, type Option } from '@/ui/form';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** Shows a not-delivered invitation link with a copy button (D-85: never claim the email was sent). */
function InvitationLink({ link }: { link: string }) {
  const t = useTranslations();
  const [copied, setCopied] = useState(false);
  return (
    <div className="sm-col portal-gap-sm">
      <label className="sm-field__label" htmlFor="invite-link">
        {t('employer.team.linkLabel')}
      </label>
      <div className="portal-inline">
        <input id="invite-link" className="sm-input" readOnly value={link} onFocus={(e) => e.target.select()} />
        <button
          type="button"
          className="sm-btn sm-btn--secondary sm-btn--sm"
          onClick={() => {
            void navigator.clipboard?.writeText(link).then(() => setCopied(true));
          }}
        >
          {copied ? t('employer.team.copied') : t('employer.team.copy')}
        </button>
      </div>
      <span className="sm-field__helper">{t('employer.team.linkHelper')}</span>
    </div>
  );
}

export function InviteForm({ action, roles }: { action: Action; roles: Option[] }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  const link = state.status === 'success' ? state.data?.link : undefined;
  return (
    <form action={formAction} className="sm-col" key={state.status === 'success' ? 'sent' : 'form'}>
      <FormAlert state={state} />
      {link ? <InvitationLink link={link} /> : null}
      <Field
        name="email"
        type="email"
        label={t('employer.team.inviteEmail')}
        autoComplete="off"
        inputMode="email"
        maxLength={254}
        required
        defaultValue={val('email')}
        error={err('email')}
      />
      <SelectField
        name="role"
        label={t('employer.team.inviteRole')}
        options={roles}
        required
        defaultValue={val('role', 'recruiter')}
        error={err('role')}
        helper={t('employer.team.roleHelper')}
      />
      <SubmitButton>{t('employer.team.sendInvite')}</SubmitButton>
    </form>
  );
}

/**
 * A one-button form for a row action (hidden inputs + submit), with its own result message.
 * `confirm` puts the button behind a disclosure so destructive actions take two deliberate clicks.
 */
export function RowAction({
  action,
  hidden,
  label,
  variant = 'ghost',
  confirm,
}: {
  action: Action;
  hidden: Record<string, string>;
  label: string;
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost';
  confirm?: ReactNode;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  const link = state.status === 'success' ? state.data?.link : undefined;
  const form = (
    <form action={formAction} className="sm-col portal-gap-sm">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <FormAlert state={state} />
      {link ? <InvitationLink link={link} /> : null}
      {state.status === 'success' && !link ? null : (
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

export function RoleForm({
  action,
  user,
  role,
  roles,
  label,
  field = 'role',
  submitLabel,
}: {
  action: Action;
  user: string;
  role: string;
  roles: Option[];
  label: string;
  /** Form field name (role, or access for the billing-access control). */
  field?: 'role' | 'access';
  submitLabel?: string;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="portal-inline">
      <input type="hidden" name="user" value={user} />
      <label className="sm-visually-hidden" htmlFor={`${field}-${user}`}>
        {label}
      </label>
      <select id={`${field}-${user}`} name={field} className="sm-select portal-select-sm" defaultValue={role}>
        {roles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
      <SubmitButton variant="secondary" size="sm">
        {submitLabel ?? t('employer.team.saveRole')}
      </SubmitButton>
      <FormAlert state={state} />
    </form>
  );
}

/** Invitation acceptance (link page or onboarding list). */
export function AcceptForm({
  action,
  hidden,
  label,
}: {
  action: Action;
  hidden: Record<string, string>;
  label: string;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="sm-col portal-gap-sm">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <FormAlert state={state} />
      <SubmitButton>{label}</SubmitButton>
    </form>
  );
}
