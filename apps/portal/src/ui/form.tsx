'use client';

// Design-system form controls (DS TextField, Select, Textarea, Checkbox, Button, Banner) for portal
// forms driven by server actions. Errors are i18n keys translated here; every control has a visible
// label, `aria-invalid` and an error linked with `aria-describedby` (DS accessibility rules).
import { useId, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'use-intl';
import type { FormState } from '@/lib/forms';
import { Icon } from './Icon';

type T = ReturnType<typeof useTranslations>;
const tr = (t: T, key: string) => t(key as never);

function Message({ id, error, helper }: { id: string; error?: string; helper?: string }) {
  const t = useTranslations();
  if (error) {
    return (
      <span id={id} className="sm-field__error" role="alert">
        <Icon name="alert-triangle" size="sm" />
        {tr(t, error)}
      </span>
    );
  }
  return helper ? (
    <span id={id} className="sm-field__helper">
      {helper}
    </span>
  ) : null;
}

function Label({ htmlFor, label, required }: { htmlFor: string; label: string; required?: boolean }) {
  return (
    <label className="sm-field__label" htmlFor={htmlFor}>
      {label}
      {required ? (
        <span className="sm-req" aria-hidden="true">
          *
        </span>
      ) : null}
    </label>
  );
}

export function Field({
  name,
  label,
  type = 'text',
  defaultValue,
  error,
  helper,
  required,
  autoComplete,
  inputMode,
  maxLength,
  placeholder,
  prefix,
  min,
  max,
  step,
  disabled,
  wide,
}: {
  name: string;
  label: string;
  type?: string;
  defaultValue?: string;
  error?: string;
  helper?: string;
  required?: boolean;
  autoComplete?: string;
  inputMode?: 'text' | 'numeric' | 'tel' | 'email' | 'url' | 'decimal';
  maxLength?: number;
  placeholder?: string;
  prefix?: string;
  min?: string;
  max?: string;
  step?: string;
  disabled?: boolean;
  wide?: boolean;
}) {
  const id = useId();
  const msgId = `${id}-msg`;
  const input = (
    <input
      id={id}
      className="sm-input"
      name={name}
      type={type}
      defaultValue={defaultValue}
      required={required}
      autoComplete={autoComplete}
      inputMode={inputMode}
      maxLength={maxLength}
      placeholder={placeholder}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-describedby={error || helper ? msgId : undefined}
    />
  );
  return (
    <div className={wide ? 'sm-field portal-field--wide' : 'sm-field'}>
      <Label htmlFor={id} label={label} required={required} />
      {prefix ? (
        <div className="sm-input-group">
          <span className="sm-input-group__prefix">{prefix}</span>
          {input}
        </div>
      ) : (
        input
      )}
      <Message id={msgId} error={error} helper={helper} />
    </div>
  );
}

export function TextareaField({
  name,
  label,
  defaultValue,
  error,
  helper,
  required,
  maxLength,
  rows = 5,
}: {
  name: string;
  label: string;
  defaultValue?: string;
  error?: string;
  helper?: string;
  required?: boolean;
  maxLength?: number;
  rows?: number;
}) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className="sm-field portal-field--wide">
      <Label htmlFor={id} label={label} required={required} />
      <textarea
        id={id}
        className="sm-input sm-textarea"
        name={name}
        defaultValue={defaultValue}
        required={required}
        maxLength={maxLength}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || helper ? msgId : undefined}
      />
      <Message id={msgId} error={error} helper={helper} />
    </div>
  );
}

export interface Option {
  value: string;
  label: string;
}

export function SelectField({
  name,
  label,
  options,
  defaultValue,
  error,
  helper,
  required,
  placeholder,
  disabled,
}: {
  name: string;
  label: string;
  options: readonly Option[];
  defaultValue?: string;
  error?: string;
  helper?: string;
  required?: boolean;
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const msgId = `${id}-msg`;
  return (
    <div className="sm-field">
      <Label htmlFor={id} label={label} required={required} />
      <div className="sm-select-wrap">
        <select
          id={id}
          className="sm-select"
          name={name}
          defaultValue={defaultValue ?? ''}
          required={required}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || helper ? msgId : undefined}
        >
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon name="chevron-down" />
      </div>
      <Message id={msgId} error={error} helper={helper} />
    </div>
  );
}

export function CheckboxField({
  name,
  label,
  defaultChecked,
  error,
  value = 'on',
  required,
}: {
  name: string;
  label: ReactNode;
  defaultChecked?: boolean;
  error?: string;
  value?: string;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label className="sm-check" htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          name={name}
          value={value}
          defaultChecked={defaultChecked}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-msg` : undefined}
        />
        <span className="sm-check__box">
          <Icon name="check" />
        </span>
        <span>{label}</span>
      </label>
      <Message id={`${id}-msg`} error={error} />
    </div>
  );
}

/** A group of checkboxes sharing one name (multi-select taxonomy fields). */
export function CheckboxGroup({
  name,
  legend,
  options,
  selected,
  error,
  required,
}: {
  name: string;
  legend: string;
  options: readonly Option[];
  selected?: readonly string[];
  error?: string;
  required?: boolean;
}) {
  const id = useId();
  return (
    <fieldset className="sm-fieldset portal-field--wide" aria-describedby={error ? `${id}-msg` : undefined}>
      <legend>
        {legend}
        {required ? (
          <span className="sm-req" aria-hidden="true">
            *
          </span>
        ) : null}
      </legend>
      <div className="portal-check-grid">
        {options.map((o) => (
          <label key={o.value} className="sm-check">
            <input
              type="checkbox"
              name={name}
              value={o.value}
              defaultChecked={selected?.includes(o.value)}
            />
            <span className="sm-check__box">
              <Icon name="check" />
            </span>
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      <Message id={`${id}-msg`} error={error} />
    </fieldset>
  );
}

export function SubmitButton({
  children,
  variant = 'primary',
  name,
  value,
  size,
  formAction,
}: {
  children: ReactNode;
  variant?: 'primary' | 'secondary' | 'destructive' | 'success' | 'ghost' | 'accent';
  name?: string;
  value?: string;
  size?: 'sm' | 'lg';
  formAction?: (form: FormData) => void;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={`sm-btn sm-btn--${variant}${size ? ` sm-btn--${size}` : ''}`}
      name={name}
      value={value}
      formAction={formAction}
      disabled={pending}
      aria-busy={pending || undefined}
    >
      {pending ? <span className="sm-spinner sm-spinner--sm" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

/** Form-level result banner (DS Banner). Field errors are shown on the fields themselves. */
export function FormAlert({ state }: { state: FormState }) {
  const t = useTranslations();
  if (state.status === 'error' && state.error) {
    return (
      <div className="sm-banner sm-banner--danger" role="alert">
        <Icon name="alert-triangle" />
        <div className="sm-banner__body">{tr(t, state.error)}</div>
      </div>
    );
  }
  if (state.status === 'error' && state.fields && Object.keys(state.fields).length) {
    return (
      <div className="sm-banner sm-banner--danger" role="alert">
        <Icon name="alert-triangle" />
        <div className="sm-banner__body">{tr(t, 'forms.fixErrors')}</div>
      </div>
    );
  }
  if (state.status === 'success' && state.message) {
    return (
      <div className="sm-banner sm-banner--success" role="status">
        <Icon name="check" />
        <div className="sm-banner__body">{tr(t, state.message)}</div>
      </div>
    );
  }
  return null;
}

/** Field error + echoed value helpers for a form state. */
export function useFormValues(state: FormState) {
  const fields = state.status === 'error' ? (state.fields ?? {}) : {};
  const values = state.status === 'error' ? (state.values ?? {}) : {};
  return {
    err: (k: string) => fields[k],
    val: (k: string, fallback?: string | null) => values[k] ?? fallback ?? undefined,
  };
}
