'use client';

import { useActionState, useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import { IDLE, type FormState } from '@/lib/forms';
import {
  CheckboxField,
  CheckboxGroup,
  Field,
  FormAlert,
  SelectField,
  SubmitButton,
  TextareaField,
  useFormValues,
  type Option,
} from '@/ui/form';
import { Icon } from '@/ui/Icon';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

export interface JobFormDefaults {
  title?: string | null;
  sectorId?: string | null;
  categoryId?: string | null;
  description?: string | null;
  responsibilities?: string | null;
  qualifications?: string | null;
  vacancies?: number | null;
  employmentTypeCode?: string | null;
  salaryDisclosed?: boolean;
  salaryNotDisclosedAck?: boolean;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryPeriod?: string | null;
  localityId?: string | null;
  addressText?: string | null;
  educationMinCode?: string | null;
  experienceCode?: string | null;
  shiftCodes?: string[];
  shiftTiming?: string | null;
  workingHours?: string | null;
  benefitCodes?: string[];
  benefitsOther?: string | null;
  skillCodes?: string[];
  applicationDeadline?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  noCandidateFeesConfirmed?: boolean;
}

export interface JobFormOptions {
  sectors: Option[];
  categories: (Option & { sectorId: string })[];
  localities: Option[];
  employmentTypes: Option[];
  education: Option[];
  experience: Option[];
  shifts: Option[];
  benefits: Option[];
  skills: Option[];
  salaryPeriods: Option[];
}

const str = (v: string | number | null | undefined) => (v === null || v === undefined ? undefined : String(v));

/** A select that reports its value (sector drives the category list). */
function ControlledSelect({
  name,
  label,
  options,
  value,
  onChange,
  placeholder,
  error,
  required,
}: {
  name: string;
  label: string;
  options: readonly Option[];
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  error?: string;
  required?: boolean;
}) {
  const t = useTranslations();
  const id = useId();
  return (
    <div className="sm-field">
      <label className="sm-field__label" htmlFor={id}>
        {label}
        {required ? (
          <span className="sm-req" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      <div className="sm-select-wrap">
        <select
          id={id}
          name={name}
          className="sm-select"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-msg` : undefined}
        >
          <option value="">{placeholder}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </div>
      {error ? (
        <span id={`${id}-msg`} className="sm-field__error" role="alert">
          <Icon name="alert-triangle" size="sm" />
          {t(error as never)}
        </span>
      ) : null}
    </div>
  );
}

/** Read-only value of a locked field, still submitted so the server sees it unchanged (D-16). */
function Locked({ label, display, name, values }: { label: string; display: string; name: string; values: string[] }) {
  const t = useTranslations();
  return (
    <div className="sm-field">
      <span className="sm-field__label">
        {label} <Icon name="lock" size="sm" />
      </span>
      <span className="portal-locked">{display || '—'}</span>
      <span className="sm-field__helper">{t('employer.jobs.form.lockedHelper')}</span>
      {values.map((v, i) => (
        <input key={`${name}-${i}`} type="hidden" name={name} value={v} />
      ))}
    </div>
  );
}

export function JobForm({
  action,
  jobId,
  live,
  defaults,
  options,
  locked = [],
  today,
}: {
  action: Action;
  jobId?: string;
  live?: boolean;
  defaults: JobFormDefaults;
  options: JobFormOptions;
  locked?: readonly string[];
  today: string;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  const echoed = state.status === 'error' ? state.values : undefined;
  const list = (k: string, fallback: string[] = []) =>
    echoed ? (echoed[k] ? echoed[k]!.split(',') : []) : fallback;
  const [sector, setSector] = useState(val('sectorId', defaults.sectorId) ?? '');
  const [category, setCategory] = useState(val('categoryId', defaults.categoryId) ?? '');
  const [disclosed, setDisclosed] = useState(
    (echoed?.salaryDisclosed ?? String(defaults.salaryDisclosed ?? true)) !== 'false',
  );
  const isLocked = (k: string) => locked.includes(k);
  const labelOf = (opts: readonly Option[], v?: string | null) => opts.find((o) => o.value === v)?.label ?? '';
  const choose = t('forms.choose');
  const categories = options.categories.filter((c) => c.sectorId === sector);

  return (
    <form action={formAction} className="portal-form" noValidate>
      <FormAlert state={state} />
      {jobId ? <input type="hidden" name="jobId" value={jobId} /> : null}
      {locked.length ? (
        <div className="sm-banner sm-banner--info" role="note">
          <Icon name="lock" />
          <div className="sm-banner__body">{t('employer.jobs.form.lockedBanner')}</div>
        </div>
      ) : null}

      <fieldset className="portal-form__section">
        <legend className="portal-form__legend">{t('employer.jobs.form.basics')}</legend>
        {isLocked('title') ? (
          <Locked label={t('employer.jobs.form.title')} display={defaults.title ?? ''} name="title" values={[defaults.title ?? '']} />
        ) : (
          <Field
            name="title"
            label={t('employer.jobs.form.title')}
            helper={t('employer.jobs.form.titleHelper')}
            maxLength={80}
            required
            defaultValue={val('title', defaults.title)}
            error={err('title')}
          />
        )}
        {isLocked('sectorId') ? (
          <>
            <Locked label={t('employer.jobs.form.sector')} display={labelOf(options.sectors, defaults.sectorId)} name="sectorId" values={[defaults.sectorId ?? '']} />
            <Locked label={t('employer.jobs.form.category')} display={labelOf(options.categories, defaults.categoryId)} name="categoryId" values={[defaults.categoryId ?? '']} />
          </>
        ) : (
          <>
            <ControlledSelect
              name="sectorId"
              label={t('employer.jobs.form.sector')}
              options={options.sectors}
              value={sector}
              onChange={(v) => {
                setSector(v);
                setCategory('');
              }}
              placeholder={choose}
              error={err('sectorId')}
              required
            />
            <ControlledSelect
              name="categoryId"
              label={t('employer.jobs.form.category')}
              options={categories}
              value={category}
              onChange={setCategory}
              placeholder={sector ? choose : t('employer.jobs.form.chooseSectorFirst')}
              error={err('categoryId')}
              required
            />
          </>
        )}
        <Field
          name="vacancies"
          type="number"
          inputMode="numeric"
          min="1"
          max="500"
          label={t('employer.jobs.form.vacancies')}
          required
          defaultValue={val('vacancies', str(defaults.vacancies ?? 1))}
          error={err('vacancies')}
        />
        {isLocked('employmentTypeCode') ? (
          <Locked label={t('employer.jobs.form.employmentType')} display={labelOf(options.employmentTypes, defaults.employmentTypeCode)} name="employmentTypeCode" values={[defaults.employmentTypeCode ?? '']} />
        ) : (
          <SelectField
            name="employmentTypeCode"
            label={t('employer.jobs.form.employmentType')}
            options={options.employmentTypes}
            placeholder={choose}
            required
            defaultValue={val('employmentTypeCode', defaults.employmentTypeCode)}
            error={err('employmentTypeCode')}
          />
        )}
      </fieldset>

      <fieldset className="portal-form__section">
        <legend className="portal-form__legend">{t('employer.jobs.form.aboutJob')}</legend>
        <TextareaField
          name="description"
          label={t('employer.jobs.form.description')}
          helper={t('employer.jobs.form.descriptionHelper')}
          maxLength={4000}
          rows={6}
          required
          defaultValue={val('description', defaults.description)}
          error={err('description')}
        />
        <TextareaField
          name="responsibilities"
          label={t('employer.jobs.form.responsibilities')}
          maxLength={2000}
          rows={4}
          defaultValue={val('responsibilities', defaults.responsibilities)}
          error={err('responsibilities')}
        />
        <TextareaField
          name="qualifications"
          label={t('employer.jobs.form.qualifications')}
          maxLength={2000}
          rows={3}
          defaultValue={val('qualifications', defaults.qualifications)}
          error={err('qualifications')}
        />
      </fieldset>

      <fieldset className="portal-form__section">
        <legend className="portal-form__legend">{t('employer.jobs.form.pay')}</legend>
        {isLocked('salaryMin') ? (
          <>
            <Locked
              label={t('employer.jobs.form.pay')}
              display={
                defaults.salaryDisclosed
                  ? `₹${defaults.salaryMin ?? ''}–₹${defaults.salaryMax ?? ''} / ${labelOf(options.salaryPeriods, defaults.salaryPeriod)}`
                  : t('employer.jobs.form.payHidden')
              }
              name="salaryDisclosed"
              values={[String(defaults.salaryDisclosed ?? true)]}
            />
            <input type="hidden" name="salaryMin" value={str(defaults.salaryMin) ?? ''} />
            <input type="hidden" name="salaryMax" value={str(defaults.salaryMax) ?? ''} />
            <input type="hidden" name="salaryPeriod" value={defaults.salaryPeriod ?? ''} />
            {defaults.salaryNotDisclosedAck ? <input type="hidden" name="salaryNotDisclosedAck" value="on" /> : null}
          </>
        ) : (
          <>
            <div className="sm-field portal-field--wide" role="radiogroup" aria-label={t('employer.jobs.form.showPay')}>
              <span className="sm-field__label">{t('employer.jobs.form.showPay')}</span>
              <div className="portal-inline">
                {[true, false].map((v) => (
                  <label key={String(v)} className="sm-check">
                    <input
                      type="radio"
                      name="salaryDisclosed"
                      value={String(v)}
                      checked={disclosed === v}
                      onChange={() => setDisclosed(v)}
                    />
                    <span>{v ? t('employer.jobs.form.payShow') : t('employer.jobs.form.payHide')}</span>
                  </label>
                ))}
              </div>
            </div>
            {disclosed ? (
              <>
                <Field
                  name="salaryMin"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  prefix="₹"
                  label={t('employer.jobs.form.salaryMin')}
                  defaultValue={val('salaryMin', str(defaults.salaryMin))}
                  error={err('salaryMin')}
                />
                <Field
                  name="salaryMax"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  prefix="₹"
                  label={t('employer.jobs.form.salaryMax')}
                  defaultValue={val('salaryMax', str(defaults.salaryMax))}
                  error={err('salaryMax')}
                />
                <SelectField
                  name="salaryPeriod"
                  label={t('employer.jobs.form.salaryPeriod')}
                  options={options.salaryPeriods}
                  placeholder={choose}
                  defaultValue={val('salaryPeriod', defaults.salaryPeriod ?? 'month')}
                  error={err('salaryPeriod')}
                />
              </>
            ) : (
              <CheckboxField
                name="salaryNotDisclosedAck"
                label={t('employer.jobs.form.payHiddenAck')}
                defaultChecked={echoed ? echoed.salaryNotDisclosedAck === 'on' : defaults.salaryNotDisclosedAck}
                error={err('salaryNotDisclosedAck')}
              />
            )}
          </>
        )}
      </fieldset>

      <fieldset className="portal-form__section">
        <legend className="portal-form__legend">{t('employer.jobs.form.whereWhen')}</legend>
        {isLocked('localityId') ? (
          <Locked label={t('employer.jobs.form.locality')} display={labelOf(options.localities, defaults.localityId)} name="localityId" values={[defaults.localityId ?? '']} />
        ) : (
          <SelectField
            name="localityId"
            label={t('employer.jobs.form.locality')}
            options={options.localities}
            placeholder={choose}
            required
            defaultValue={val('localityId', defaults.localityId)}
            error={err('localityId')}
          />
        )}
        <Field
          name="addressText"
          label={t('employer.jobs.form.address')}
          helper={t('employer.jobs.form.addressHelper')}
          maxLength={200}
          defaultValue={val('addressText', defaults.addressText)}
          error={err('addressText')}
        />
        {isLocked('shiftCodes') ? (
          <Locked
            label={t('employer.jobs.form.shifts')}
            display={(defaults.shiftCodes ?? []).map((c) => labelOf(options.shifts, c)).join(', ')}
            name="shiftCodes"
            values={defaults.shiftCodes ?? []}
          />
        ) : (
          <CheckboxGroup
            name="shiftCodes"
            legend={t('employer.jobs.form.shifts')}
            options={options.shifts}
            selected={list('shiftCodes', defaults.shiftCodes)}
            required
            error={err('shiftCodes')}
          />
        )}
        <Field
          name="shiftTiming"
          label={t('employer.jobs.form.shiftTiming')}
          placeholder={t('employer.jobs.form.shiftTimingPlaceholder')}
          maxLength={80}
          defaultValue={val('shiftTiming', defaults.shiftTiming)}
          error={err('shiftTiming')}
        />
        <Field
          name="workingHours"
          label={t('employer.jobs.form.workingHours')}
          maxLength={80}
          defaultValue={val('workingHours', defaults.workingHours)}
          error={err('workingHours')}
        />
      </fieldset>

      <fieldset className="portal-form__section">
        <legend className="portal-form__legend">{t('employer.jobs.form.requirements')}</legend>
        <SelectField
          name="educationMinCode"
          label={t('employer.jobs.form.education')}
          options={options.education}
          placeholder={choose}
          required
          defaultValue={val('educationMinCode', defaults.educationMinCode)}
          error={err('educationMinCode')}
        />
        <SelectField
          name="experienceCode"
          label={t('employer.jobs.form.experience')}
          options={options.experience}
          placeholder={choose}
          required
          defaultValue={val('experienceCode', defaults.experienceCode)}
          error={err('experienceCode')}
        />
        <CheckboxGroup
          name="skillCodes"
          legend={t('employer.jobs.form.skills')}
          options={options.skills}
          selected={list('skillCodes', defaults.skillCodes)}
          error={err('skillCodes')}
        />
        <CheckboxGroup
          name="benefitCodes"
          legend={t('employer.jobs.form.benefits')}
          options={options.benefits}
          selected={list('benefitCodes', defaults.benefitCodes)}
          error={err('benefitCodes')}
        />
        <Field
          name="benefitsOther"
          label={t('employer.jobs.form.benefitsOther')}
          maxLength={200}
          defaultValue={val('benefitsOther', defaults.benefitsOther)}
          error={err('benefitsOther')}
        />
      </fieldset>

      <fieldset className="portal-form__section">
        <legend className="portal-form__legend">{t('employer.jobs.form.applications')}</legend>
        <Field
          name="applicationDeadline"
          type="date"
          min={today}
          label={t('employer.jobs.form.deadline')}
          helper={live ? t('employer.jobs.form.deadlineLiveHelper') : t('employer.jobs.form.deadlineHelper')}
          required
          defaultValue={val('applicationDeadline', defaults.applicationDeadline)}
          error={err('applicationDeadline')}
        />
        <Field
          name="contactName"
          label={t('employer.jobs.form.contactName')}
          helper={t('employer.jobs.form.contactHelper')}
          maxLength={80}
          defaultValue={val('contactName', defaults.contactName)}
          error={err('contactName')}
        />
        <Field
          name="contactPhone"
          type="tel"
          inputMode="tel"
          prefix="+91"
          label={t('employer.jobs.form.contactPhone')}
          maxLength={14}
          defaultValue={val('contactPhone', defaults.contactPhone?.replace(/^\+91/, ''))}
          error={err('contactPhone')}
        />
        <Field
          name="contactEmail"
          type="email"
          inputMode="email"
          label={t('employer.jobs.form.contactEmail')}
          maxLength={254}
          defaultValue={val('contactEmail', defaults.contactEmail)}
          error={err('contactEmail')}
        />
        <CheckboxField
          name="noCandidateFeesConfirmed"
          label={t('employer.jobs.form.noFees')}
          defaultChecked={echoed ? echoed.noCandidateFeesConfirmed === 'on' : defaults.noCandidateFeesConfirmed}
          error={err('noCandidateFeesConfirmed')}
          required
        />
      </fieldset>

      {live ? (
        // D-98: how a change to a live job is handled.
        <fieldset className="portal-form__section">
          <legend className="portal-form__legend">{t('employer.jobs.review.formTitle')}</legend>
          <p className="portal-muted">{t('employer.jobs.review.formIntro')}</p>
          <ul className="portal-steps">
            <li>{t('employer.jobs.review.ruleImmediate')}</li>
            <li>{t('employer.jobs.review.ruleReview')}</li>
            <li>{t('employer.jobs.review.ruleAddress')}</li>
          </ul>
          <CheckboxField
            name="minorCorrection"
            label={
              <>
                {t('employer.jobs.review.minorLabel')}
                <span className="sm-field__helper">{t('employer.jobs.review.minorHelper')}</span>
              </>
            }
            defaultChecked={echoed ? echoed.minorCorrection === 'on' : false}
            error={err('minorCorrection')}
          />
        </fieldset>
      ) : null}

      <div className="portal-form__actions">
        {live ? (
          <SubmitButton name="intent" value="continue">
            {t('employer.jobs.form.saveChanges')}
          </SubmitButton>
        ) : (
          <>
            <SubmitButton name="intent" value="continue">
              {t('employer.jobs.form.saveContinue')}
            </SubmitButton>
            <SubmitButton name="intent" value="draft" variant="secondary">
              {t('employer.jobs.form.saveDraft')}
            </SubmitButton>
          </>
        )}
      </div>
    </form>
  );
}
