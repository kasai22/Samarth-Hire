'use client';

import { useActionState } from 'react';
import { useTranslations } from 'use-intl';
import { REGISTRATION_TYPES } from '@samarth/shared';
import { IDLE, type FormState } from '@/lib/forms';
import {
  Field,
  FormAlert,
  SelectField,
  SubmitButton,
  TextareaField,
  useFormValues,
  type Option,
} from '@/ui/form';

export interface CompanyDefaults {
  name?: string;
  legalName?: string | null;
  sectorId?: string;
  description?: string | null;
  website?: string | null;
  addressLine?: string;
  localityId?: string;
  pincode?: string;
  contactPerson?: string;
  contactEmail?: string;
  contactPhone?: string;
  registrationType?: string | null;
  registrationNumber?: string | null;
  gstin?: string | null;
}

/** Company profile (EMPLOYER-004/005): onboarding (create) and the Company page (edit). */
export function CompanyForm({
  action,
  sectors,
  localities,
  defaults,
  submitLabel,
  readOnly,
}: {
  action: (prev: FormState, form: FormData) => Promise<FormState>;
  sectors: readonly Option[];
  localities: readonly Option[];
  defaults: CompanyDefaults;
  submitLabel: string;
  readOnly?: boolean;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  const v = (k: keyof CompanyDefaults) => val(k, (defaults[k] as string | null | undefined) ?? undefined);
  const phone = (p?: string) => (p ? p.replace(/^\+91/, '') : p);
  return (
    <form action={formAction} className="portal-form" noValidate>
      <FormAlert state={state} />
      <fieldset className="portal-form__section" disabled={readOnly}>
        <legend className="portal-form__legend">{t('employer.company.sectionBusiness')}</legend>
        <Field name="name" label={t('employer.company.name')} maxLength={120} defaultValue={v('name')} error={err('name')} required />
        <Field
          name="legalName"
          label={t('employer.company.legalName')}
          helper={t('forms.optional')}
          maxLength={160}
          defaultValue={v('legalName')}
          error={err('legalName')}
        />
        <SelectField
          name="sectorId"
          label={t('employer.company.sector')}
          options={sectors}
          placeholder={t('forms.choose')}
          defaultValue={v('sectorId')}
          error={err('sectorId')}
          required
        />
        <TextareaField
          name="description"
          label={t('employer.company.description')}
          helper={t('employer.company.descriptionHelper')}
          maxLength={2000}
          defaultValue={v('description')}
          error={err('description')}
        />
        <Field
          name="website"
          type="url"
          inputMode="url"
          label={t('employer.company.website')}
          helper={t('forms.optional')}
          placeholder="https://"
          maxLength={200}
          defaultValue={v('website')}
          error={err('website')}
        />
      </fieldset>

      <fieldset className="portal-form__section" disabled={readOnly}>
        <legend className="portal-form__legend">{t('employer.company.sectionAddress')}</legend>
        <Field
          name="addressLine"
          label={t('employer.company.address')}
          autoComplete="street-address"
          maxLength={200}
          defaultValue={v('addressLine')}
          error={err('addressLine')}
          required
          wide
        />
        <SelectField
          name="localityId"
          label={t('employer.company.locality')}
          helper={t('employer.company.localityHelper')}
          options={localities}
          placeholder={t('forms.choose')}
          defaultValue={v('localityId')}
          error={err('localityId')}
          required
        />
        <Field
          name="pincode"
          label={t('employer.company.pincode')}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          defaultValue={v('pincode')}
          error={err('pincode')}
          required
        />
      </fieldset>

      <fieldset className="portal-form__section" disabled={readOnly}>
        <legend className="portal-form__legend">{t('employer.company.sectionContact')}</legend>
        <Field
          name="contactPerson"
          label={t('employer.company.contactPerson')}
          autoComplete="name"
          maxLength={80}
          defaultValue={v('contactPerson')}
          error={err('contactPerson')}
          required
        />
        <Field
          name="contactEmail"
          type="email"
          inputMode="email"
          label={t('employer.company.contactEmail')}
          maxLength={254}
          defaultValue={v('contactEmail')}
          error={err('contactEmail')}
          required
        />
        <Field
          name="contactPhone"
          type="tel"
          inputMode="tel"
          prefix="+91"
          label={t('employer.company.contactPhone')}
          maxLength={14}
          defaultValue={phone(v('contactPhone'))}
          error={err('contactPhone')}
          required
        />
      </fieldset>

      <fieldset className="portal-form__section" disabled={readOnly}>
        <legend className="portal-form__legend">{t('employer.company.sectionRegistration')}</legend>
        <p className="portal-muted portal-field--wide">{t('employer.company.registrationHelper')}</p>
        <SelectField
          name="registrationType"
          label={t('employer.company.registrationType')}
          options={REGISTRATION_TYPES.map((r) => ({ value: r, label: t(`employer.company.registrationTypes.${r}`) }))}
          placeholder={t('forms.none')}
          defaultValue={v('registrationType')}
          error={err('registrationType')}
        />
        <Field
          name="registrationNumber"
          label={t('employer.company.registrationNumber')}
          maxLength={40}
          defaultValue={v('registrationNumber')}
          error={err('registrationNumber')}
        />
        <Field
          name="gstin"
          label={t('employer.company.gstin')}
          helper={t('forms.optional')}
          maxLength={15}
          defaultValue={v('gstin')}
          error={err('gstin')}
        />
      </fieldset>
      {readOnly ? null : (
        <div className="portal-form__actions">
          <SubmitButton size="lg">{submitLabel}</SubmitButton>
        </div>
      )}
    </form>
  );
}
