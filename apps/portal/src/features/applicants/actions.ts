'use server';

import { revalidatePath } from 'next/cache';
import { atsErrorKey, interviewPayloadFromForm, isUuid } from '@/lib/applicants';
import { echoValues, formText, type FieldErrors, type FormState } from '@/lib/forms';
import { isForbidden } from '@/lib/team';
import { getEmployerContext } from '@/server/employer';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

// Applicant tracking writes (E6, brief §9). Every RPC re-checks the caller's applicant scope and
// company permission, enforces the status rules and writes the audit log; nothing here is trusted.

type Rpc = { ok: boolean; error?: string; fields?: Record<string, string>; correction?: boolean };
const unavailable: FormState = { status: 'error', error: 'shell.configRequired' };

const INTERVIEW_FIELDS: Record<string, Record<string, string>> = {
  kind: { required: 'validation.required', invalid: 'validation.invalidOption' },
  starts_at: {
    required: 'validation.required',
    invalid: 'validation.invalidDate',
    past: 'employer.interviews.errors.past',
    range: 'employer.interviews.errors.tooFar',
  },
  duration_minutes: { range: 'employer.interviews.errors.duration' },
  location: { required: 'employer.interviews.errors.locationRequired', too_long: 'validation.tooLong' },
  instructions: { too_long: 'validation.tooLong' },
  notes: { too_long: 'validation.tooLong' },
  reason: { required: 'employer.interviews.errors.reasonRequired', too_long: 'validation.tooLong' },
  body: { required: 'validation.required', too_long: 'validation.tooLong' },
};
const FORM_NAMES: Record<string, string> = { starts_at: 'startsAt', duration_minutes: 'durationMinutes' };

function fieldErrors(fields: Record<string, string> | undefined): FieldErrors {
  const out: FieldErrors = {};
  for (const [k, code] of Object.entries(fields ?? {})) {
    out[FORM_NAMES[k] ?? k] = INTERVIEW_FIELDS[k]?.[code] ?? 'validation.invalidOption';
  }
  return out;
}

function refresh(applicationId: string) {
  revalidatePath(`/applicants/${applicationId}`);
  revalidatePath('/applicants');
  revalidatePath('/interviews');
  revalidatePath('/dashboard');
}

async function run(
  fn: string,
  args: Record<string, unknown>,
  values: Record<string, string>,
): Promise<{ ok: true; r: Rpc } | { ok: false; state: FormState }> {
  const supabase = await userClient();
  if (!supabase) return { ok: false, state: unavailable };
  await getEmployerContext();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    if (isForbidden(error)) return { ok: false, state: { status: 'error', error: 'employer.errors.forbidden', values } };
    logger.error('applicants.write_failed', { fn, code: error.code });
    return { ok: false, state: { status: 'error', error: 'errors.unknown', values } };
  }
  const r = data as Rpc;
  if (!r.ok) {
    if (r.error === 'validation') {
      return { ok: false, state: { status: 'error', fields: fieldErrors(r.fields), values } };
    }
    if (r.error === 'note_required') {
      return { ok: false, state: { status: 'error', fields: { note: 'employer.applicants.errors.noteRequired' }, values } };
    }
    return { ok: false, state: { status: 'error', error: atsErrorKey(r.error), values } };
  }
  return { ok: true, r };
}

/** Moves the application to another status; a correction needs a note (checked again in SQL). */
export async function changeApplicationStatus(_prev: FormState, form: FormData): Promise<FormState> {
  const id = formText(form, 'applicationId', 64);
  const values = echoValues(form);
  if (!isUuid(id)) return { status: 'error', error: 'employer.applicants.errors.notFound' };
  const status = formText(form, 'status', 40);
  if (!status) return { status: 'error', fields: { status: 'validation.required' }, values };
  const res = await run(
    'employer_set_application_status',
    { p_application: id, p_status: status, p_note: formText(form, 'note', 600) || null },
    values,
  );
  if (!res.ok) return res.state;
  refresh(id);
  return {
    status: 'success',
    message: res.r.correction ? 'employer.applicants.statusCorrected' : 'employer.applicants.statusChanged',
  };
}

/** Adds an internal note (never visible to the candidate). */
export async function addApplicationNote(_prev: FormState, form: FormData): Promise<FormState> {
  const id = formText(form, 'applicationId', 64);
  const values = echoValues(form);
  if (!isUuid(id)) return { status: 'error', error: 'employer.applicants.errors.notFound' };
  const body = formText(form, 'body', 2100);
  if (!body) return { status: 'error', fields: { body: 'validation.required' }, values };
  const res = await run('add_application_note', { p_application: id, p_body: body }, values);
  if (!res.ok) return res.state;
  refresh(id);
  return { status: 'success', message: 'employer.applicants.notes.added' };
}

/** Schedules a new interview, or reschedules one when interviewId is present. */
export async function saveInterview(_prev: FormState, form: FormData): Promise<FormState> {
  const applicationId = formText(form, 'applicationId', 64);
  const interviewId = formText(form, 'interviewId', 64);
  const values = echoValues(form);
  if (!isUuid(applicationId)) return { status: 'error', error: 'employer.applicants.errors.notFound' };
  const p = interviewPayloadFromForm(form);
  const res = interviewId
    ? isUuid(interviewId)
      ? await run('reschedule_interview', { p_interview: interviewId, p }, values)
      : { ok: false as const, state: { status: 'error', error: 'employer.applicants.errors.notFound' } as FormState }
    : await run('schedule_interview', { p_application: applicationId, p }, values);
  if (!res.ok) return res.state;
  refresh(applicationId);
  return {
    status: 'success',
    message: interviewId ? 'employer.interviews.rescheduled' : 'employer.interviews.scheduled',
  };
}

/** Cancels an upcoming interview with an internal reason. */
export async function cancelInterview(_prev: FormState, form: FormData): Promise<FormState> {
  const applicationId = formText(form, 'applicationId', 64);
  const interviewId = formText(form, 'interviewId', 64);
  const values = echoValues(form);
  if (!isUuid(applicationId) || !isUuid(interviewId)) {
    return { status: 'error', error: 'employer.applicants.errors.notFound' };
  }
  const reason = formText(form, 'reason', 600);
  if (reason.length < 3) {
    return { status: 'error', fields: { reason: 'employer.interviews.errors.reasonRequired' }, values };
  }
  const res = await run('cancel_interview', { p_interview: interviewId, p_reason: reason }, values);
  if (!res.ok) return res.state;
  refresh(applicationId);
  return { status: 'success', message: 'employer.interviews.cancelled' };
}
