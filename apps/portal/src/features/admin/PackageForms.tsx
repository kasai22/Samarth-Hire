'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import { CheckboxField, Field, FormAlert, SubmitButton, TextareaField, useFormValues } from '@/ui/form';
import { useActionNavigation } from '@/ui/useActionNavigation';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

export interface PackageFormValues {
  id: string;
  kind: 'single_post' | 'featured_addon' | 'bundle' | 'candidate_database';
  nameEn: string;
  nameTe: string;
  descriptionEn: string;
  descriptionTe: string;
  price: string;
  gst: string;
  validityDays: string;
  featuredDays: string;
  credits: string;
  isActive: boolean;
  isPurchasable: boolean;
}

/** Edit one package of the price list. Every change needs a reason and is audited. */
export function PackageForm({ action, pkg, canManage }: { action: Action; pkg: PackageFormValues; canManage: boolean }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  useActionNavigation(state); // expired session or MFA: /login or /mfa
  const { err, val } = useFormValues(state);
  const locked = pkg.kind === 'candidate_database';
  return (
    <form action={formAction} className="portal-form sm-col portal-gap-sm">
      <input type="hidden" name="packageId" value={pkg.id} />
      <FormAlert state={state} />
      <fieldset disabled={!canManage} className="sm-col portal-gap-sm">
        <div className="portal-form__section">
          <Field name="nameEn" label={t('admin.packages.nameEn')} defaultValue={val('nameEn', pkg.nameEn)} error={err('nameEn')} maxLength={80} />
          <Field name="nameTe" label={t('admin.packages.nameTe')} defaultValue={val('nameTe', pkg.nameTe)} error={err('nameTe')} maxLength={80} />
          {locked ? null : (
            <>
              <Field name="price" label={t('admin.packages.price')} defaultValue={val('price', pkg.price)} error={err('price')} inputMode="decimal" prefix="₹" />
              <Field name="gst" label={t('admin.packages.gst')} defaultValue={val('gst', pkg.gst)} error={err('gst')} inputMode="decimal" helper={t('admin.packages.gstHelper')} />
            </>
          )}
          {pkg.kind === 'single_post' || pkg.kind === 'bundle' ? (
            <Field name="validityDays" label={t('admin.packages.validityDays')} defaultValue={val('validityDays', pkg.validityDays)} error={err('validityDays')} inputMode="numeric" />
          ) : null}
          {pkg.kind === 'featured_addon' ? (
            <Field name="featuredDays" label={t('admin.packages.featuredDays')} defaultValue={val('featuredDays', pkg.featuredDays)} error={err('featuredDays')} inputMode="numeric" />
          ) : null}
          {pkg.kind === 'bundle' ? (
            <>
              <Field
                name="credits"
                label={t('admin.packages.credits')}
                defaultValue={val('credits', pkg.credits)}
                error={err('credits')}
                inputMode="numeric"
                helper={t('admin.packages.creditsHelper')}
              />
            </>
          ) : null}
        </div>
        <TextareaField name="descriptionEn" label={t('admin.packages.descriptionEn')} defaultValue={val('descriptionEn', pkg.descriptionEn)} error={err('descriptionEn')} maxLength={300} />
        <TextareaField name="descriptionTe" label={t('admin.packages.descriptionTe')} defaultValue={val('descriptionTe', pkg.descriptionTe)} error={err('descriptionTe')} maxLength={300} />
        <CheckboxField name="isActive" label={t('admin.packages.isActive')} defaultChecked={pkg.isActive} />
        {locked ? (
          <p className="portal-muted">{t('admin.packages.cdbLocked')}</p>
        ) : (
          <CheckboxField name="isPurchasable" label={t('admin.packages.isPurchasable')} defaultChecked={pkg.isPurchasable} error={err('isPurchasable')} />
        )}
        <TextareaField name="reason" label={t('admin.reason')} helper={t('admin.reasonHelper')} error={err('reason')} maxLength={500} />
        {canManage ? (
          <div className="portal-form__actions">
            <SubmitButton>{t('admin.packages.save')}</SubmitButton>
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}

/** Credit expiry term and reminder days (D-100). New terms apply to credits bought afterwards. */
export function CreditPolicyForm({
  action,
  months,
  reminderDays,
  canManage,
}: {
  action: Action;
  months: number;
  reminderDays: number[];
  canManage: boolean;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  useActionNavigation(state); // expired session or MFA: /login or /mfa
  const { err, val } = useFormValues(state);
  return (
    <form action={formAction} className="portal-form sm-col portal-gap-sm">
      <FormAlert state={state} />
      <fieldset disabled={!canManage} className="sm-col portal-gap-sm">
        <div className="portal-form__section">
          <Field
            name="months"
            label={t('admin.packages.policy.months')}
            defaultValue={val('months', String(months))}
            error={err('months')}
            inputMode="numeric"
            helper={t('admin.packages.policy.monthsHelper')}
          />
          <Field
            name="reminderDays"
            label={t('admin.packages.policy.reminderDays')}
            defaultValue={val('reminderDays', reminderDays.join(', '))}
            error={err('reminderDays')}
            helper={t('admin.packages.policy.reminderHelper')}
          />
        </div>
        <TextareaField name="reason" label={t('admin.reason')} helper={t('admin.reasonHelper')} error={err('reason')} maxLength={500} />
        {canManage ? (
          <div className="portal-form__actions">
            <SubmitButton>{t('admin.packages.policy.save')}</SubmitButton>
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}
