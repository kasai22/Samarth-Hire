'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SelectField, SubmitButton, useFormValues, type Option } from '@/ui/form';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

export function InviteAdminForm({ action, roles }: { action: Action; roles: Option[] }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  return (
    <form action={formAction} className="sm-col" key={state.status === 'success' ? 'done' : 'form'}>
      <FormAlert state={state} />
      <Field
        name="fullName"
        label={t('admin.admins.fullName')}
        maxLength={80}
        required
        defaultValue={val('fullName')}
        error={err('fullName')}
      />
      <Field
        name="email"
        type="email"
        label={t('admin.admins.email')}
        inputMode="email"
        autoComplete="off"
        maxLength={254}
        required
        defaultValue={val('email')}
        error={err('email')}
      />
      <SelectField
        name="role"
        label={t('admin.admins.role')}
        options={roles}
        required
        placeholder={t('forms.choose')}
        defaultValue={val('role')}
        error={err('role')}
      />
      <SubmitButton>{t('admin.admins.invite')}</SubmitButton>
    </form>
  );
}

/** Role change or (de)activation of another admin: always with a recorded reason. */
export function AdminChangeForm({
  action,
  user,
  roles,
  role,
  active,
  label,
  summary,
  variant = 'secondary',
}: {
  action: Action;
  user: string;
  roles?: Option[];
  role?: string;
  active?: boolean;
  label: string;
  summary: string;
  variant?: 'secondary' | 'destructive' | 'primary';
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err } = useFormValues(state);
  return (
    <details className="portal-confirm">
      <summary className="sm-btn sm-btn--ghost sm-btn--sm">{summary}</summary>
      <div className="portal-confirm__body">
        <form action={formAction} className="sm-col portal-gap-sm">
          <FormAlert state={state} />
          <input type="hidden" name="user" value={user} />
          {active !== undefined ? <input type="hidden" name="active" value={String(active)} /> : null}
          {roles ? (
            <SelectField name="role" label={t('admin.admins.role')} options={roles} defaultValue={role} error={err('role')} />
          ) : null}
          <Field
            name="reason"
            label={t('admin.reason')}
            helper={t('admin.reasonHelper')}
            maxLength={500}
            required
            error={err('reason')}
          />
          <SubmitButton variant={variant} size="sm">
            {label}
          </SubmitButton>
        </form>
      </div>
    </details>
  );
}
