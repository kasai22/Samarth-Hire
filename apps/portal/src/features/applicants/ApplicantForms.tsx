'use client';

import { useActionState, useEffect, useId, useRef } from 'react';
import { useTranslations } from 'use-intl';
import { INTERVIEW_KINDS, type ApplicationStatus, type InterviewKind } from '@samarth/shared';
import { isoToIndiaLocal } from '@/lib/applicants';
import { IDLE, type FormState } from '@/lib/forms';
import { Field, FormAlert, SelectField, SubmitButton, TextareaField, useFormValues } from '@/ui/form';
import { Icon } from '@/ui/Icon';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

/** Clears the form after a successful submit (the page re-renders with the saved data). */
function useResetOnSuccess(state: FormState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'success') ref.current?.reset();
  }, [state]);
  return ref;
}

/**
 * Status menu (brief §9). Standard moves come from the shared state machine; corrections (other
 * statuses) are listed separately for Owners/HR Admins and need a note. The database re-checks both.
 */
export function StatusForm({
  action,
  applicationId,
  standard,
  corrections,
  windowDays,
}: {
  action: Action;
  applicationId: string;
  standard: ApplicationStatus[];
  corrections: ApplicationStatus[];
  windowDays: number;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  const ref = useResetOnSuccess(state);
  const id = useId();
  if (standard.length === 0 && corrections.length === 0) return null;
  return (
    <form ref={ref} action={formAction} className="sm-col portal-gap-sm" noValidate>
      <input type="hidden" name="applicationId" value={applicationId} />
      <FormAlert state={state} />
      <div className="sm-field">
        <label className="sm-field__label" htmlFor={`${id}-status`}>
          {t('employer.applicants.status.moveTo')}
        </label>
        <div className="sm-select-wrap">
          <select
            id={`${id}-status`}
            className="sm-select"
            name="status"
            defaultValue={val('status', '')}
            required
            aria-invalid={err('status') ? true : undefined}
            aria-describedby={err('status') ? `${id}-status-msg` : undefined}
          >
            <option value="">{t('employer.applicants.status.choose')}</option>
            {standard.length ? (
              <optgroup label={t('employer.applicants.status.next')}>
                {standard.map((s) => (
                  <option key={s} value={s}>
                    {t(`status.application.${s}`)}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {corrections.length ? (
              <optgroup label={t('employer.applicants.status.corrections')}>
                {corrections.map((s) => (
                  <option key={s} value={s}>
                    {t(`status.application.${s}`)}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <Icon name="chevron-down" />
        </div>
        {err('status') ? (
          <span id={`${id}-status-msg`} className="sm-field__error" role="alert">
            <Icon name="alert-triangle" size="sm" />
            {t(err('status') as never)}
          </span>
        ) : null}
      </div>
      <TextareaField
        name="note"
        label={t('employer.applicants.status.note')}
        helper={
          corrections.length
            ? t('employer.applicants.status.noteHelpCorrection', { days: windowDays })
            : t('employer.applicants.status.noteHelp')
        }
        maxLength={500}
        rows={2}
        defaultValue={val('note')}
        error={err('note')}
      />
      <div>
        <SubmitButton size="sm">{t('employer.applicants.status.save')}</SubmitButton>
      </div>
    </form>
  );
}

/** Internal note (never shown to the candidate). */
export function NoteForm({ action, applicationId }: { action: Action; applicationId: string }) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={formAction} className="sm-col portal-gap-sm" noValidate>
      <input type="hidden" name="applicationId" value={applicationId} />
      <FormAlert state={state} />
      <TextareaField
        name="body"
        label={t('employer.applicants.notes.label')}
        helper={t('employer.applicants.notes.helper')}
        maxLength={2000}
        rows={3}
        required
        defaultValue={state.status === 'error' ? val('body') : undefined}
        error={err('body')}
      />
      <div>
        <SubmitButton size="sm" variant="secondary">
          {t('employer.applicants.notes.add')}
        </SubmitButton>
      </div>
    </form>
  );
}

export interface InterviewDefaults {
  id: string;
  kind: InterviewKind;
  starts_at: string;
  duration_minutes: number;
  location: string | null;
  instructions: string | null;
  notes: string | null;
}

/** Schedule an interview, or reschedule `interview` (D-85). Times are India time. */
export function InterviewForm({
  action,
  applicationId,
  interview,
}: {
  action: Action;
  applicationId: string;
  interview?: InterviewDefaults;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  const v = (name: string, fallback: string | null | undefined) =>
    state.status === 'error' ? val(name) : (fallback ?? '');
  return (
    <form action={formAction} className="portal-form sm-col portal-gap-sm" noValidate>
      <input type="hidden" name="applicationId" value={applicationId} />
      {interview ? <input type="hidden" name="interviewId" value={interview.id} /> : null}
      <FormAlert state={state} />
      {state.status === 'success' ? null : (
        <>
          <div className="portal-grid-2">
            <SelectField
              name="kind"
              label={t('employer.interviews.fields.kind')}
              options={INTERVIEW_KINDS.map((k) => ({ value: k, label: t(`employer.interviews.kind.${k}`) }))}
              defaultValue={v('kind', interview?.kind ?? 'in_person')}
              required
              error={err('kind')}
            />
            <Field
              name="startsAt"
              type="datetime-local"
              label={t('employer.interviews.fields.startsAt')}
              helper={t('employer.interviews.fields.startsAtHelp')}
              defaultValue={v('startsAt', isoToIndiaLocal(interview?.starts_at))}
              required
              error={err('startsAt')}
            />
            <Field
              name="durationMinutes"
              type="number"
              inputMode="numeric"
              min="10"
              max="480"
              step="5"
              label={t('employer.interviews.fields.duration')}
              defaultValue={v('durationMinutes', String(interview?.duration_minutes ?? 30))}
              error={err('durationMinutes')}
            />
            <Field
              name="location"
              label={t('employer.interviews.fields.location')}
              helper={t('employer.interviews.fields.locationHelp')}
              maxLength={200}
              defaultValue={v('location', interview?.location)}
              error={err('location')}
            />
          </div>
          <TextareaField
            name="instructions"
            label={t('employer.interviews.fields.instructions')}
            helper={t('employer.interviews.fields.instructionsHelp')}
            maxLength={500}
            rows={2}
            defaultValue={v('instructions', interview?.instructions)}
            error={err('instructions')}
          />
          <TextareaField
            name="notes"
            label={t('employer.interviews.fields.notes')}
            helper={t('employer.interviews.fields.notesHelp')}
            maxLength={1000}
            rows={2}
            defaultValue={v('notes', interview?.notes)}
            error={err('notes')}
          />
          <div>
            <SubmitButton size="sm">
              {interview ? t('employer.interviews.reschedule') : t('employer.interviews.schedule')}
            </SubmitButton>
          </div>
        </>
      )}
    </form>
  );
}

/** Cancel an upcoming interview with an internal reason; the candidate is told there is an update. */
export function CancelInterviewForm({
  action,
  applicationId,
  interviewId,
}: {
  action: Action;
  applicationId: string;
  interviewId: string;
}) {
  const t = useTranslations();
  const [state, formAction] = useActionState(action, IDLE);
  const { err, val } = useFormValues(state);
  return (
    <form action={formAction} className="sm-col portal-gap-sm" noValidate>
      <input type="hidden" name="applicationId" value={applicationId} />
      <input type="hidden" name="interviewId" value={interviewId} />
      <FormAlert state={state} />
      {state.status === 'success' ? null : (
        <>
          <Field
            name="reason"
            label={t('employer.interviews.fields.cancelReason')}
            helper={t('employer.interviews.fields.cancelReasonHelp')}
            maxLength={500}
            required
            defaultValue={val('reason')}
            error={err('reason')}
          />
          <div>
            <SubmitButton size="sm" variant="destructive">
              {t('employer.interviews.cancel')}
            </SubmitButton>
          </div>
        </>
      )}
    </form>
  );
}
