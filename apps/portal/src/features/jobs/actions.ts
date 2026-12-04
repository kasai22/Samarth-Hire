'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { dbFieldErrors, echoValues, formList, formText, type FormState } from '@/lib/forms';
import { CLOSE_REASONS, jobPayloadFromForm } from '@/lib/job-form';
import { isForbidden } from '@/lib/team';
import { getEmployerContext } from '@/server/employer';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

// Job writes (brief §6). The save_job / job_action RPCs re-check permissions, validate every field
// and enforce the D-16 locks; nothing here is trusted by the database.

const unavailable: FormState = { status: 'error', error: 'shell.configRequired' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Rpc = {
  ok: boolean;
  error?: string;
  fields?: Record<string, string>;
  job_id?: string;
  status?: string;
  /** D-98: 'pending' when material changes wait for review, 'none' when everything went live. */
  review?: 'pending' | 'none';
  paused?: boolean;
  unchanged?: boolean;
};

const JOB_ERRORS: Record<string, string> = {
  not_found: 'employer.jobs.errors.notFound',
  not_editable: 'employer.jobs.errors.notEditable',
  invalid_state: 'employer.jobs.errors.invalidState',
  expired: 'employer.jobs.errors.expired',
  has_orders: 'employer.jobs.errors.hasOrders',
  locked: 'employer.jobs.errors.locked',
  under_review: 'employer.jobs.errors.underReview',
  no_revision: 'employer.jobs.errors.noRevision',
  forbidden: 'employer.errors.forbidden',
};
const jobErrorKey = (code?: string) => (code && JOB_ERRORS[code]) || 'errors.unknown';

/** Create or save a job. intent=draft keeps editing; intent=continue opens the job page. */
export async function saveJob(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  await getEmployerContext();
  const jobId = formText(form, 'jobId', 64);
  const values = echoValues(form);
  const { data, error } = await supabase.rpc('save_job', {
    p_job: UUID.test(jobId) ? jobId : null,
    p: jobPayloadFromForm(form),
  });
  if (error) {
    if (isForbidden(error)) return { status: 'error', error: 'employer.errors.forbidden', values };
    logger.error('jobs.save_failed', { code: error.code });
    return { status: 'error', error: 'errors.unknown', values };
  }
  const r = data as Rpc;
  if (!r.ok) {
    if (r.error === 'validation' || r.error === 'locked' || r.error === 'not_minor') {
      return {
        status: 'error',
        error:
          r.error === 'locked'
            ? 'employer.jobs.errors.locked'
            : r.error === 'not_minor'
              ? 'employer.jobs.errors.notMinor'
              : undefined,
        fields: dbFieldErrors(r.fields),
        values,
      };
    }
    return { status: 'error', error: jobErrorKey(r.error), values };
  }
  revalidatePath('/jobs');
  revalidatePath(`/jobs/${r.job_id}`);
  // D-98: material changes of a live job wait for review; say so on the job page.
  if (r.review === 'pending') redirect(`/jobs/${r.job_id}?review=${r.paused ? 'paused' : 'pending'}`);
  if (formText(form, 'intent') === 'continue' || !UUID.test(jobId)) {
    redirect(`/jobs/${r.job_id}${UUID.test(jobId) ? (r.unchanged ? '?unchanged=1' : '?saved=1') : '?created=1'}`);
  }
  return { status: 'success', message: 'employer.jobs.saved' };
}

export async function jobAction(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const jobId = formText(form, 'jobId', 64);
  const action = formText(form, 'action', 20);
  const reason = formText(form, 'reason', 40);
  if (!UUID.test(jobId) || !['pause', 'resume', 'close'].includes(action)) {
    return { status: 'error', error: 'employer.jobs.errors.notFound' };
  }
  if (action === 'close' && reason && !(CLOSE_REASONS as readonly string[]).includes(reason)) {
    return { status: 'error', fields: { reason: 'validation.invalidOption' } };
  }
  const { data, error } = await supabase.rpc('job_action', { p_job: jobId, p_action: action, p_reason: reason || null });
  if (error) {
    if (isForbidden(error)) return { status: 'error', error: 'employer.errors.forbidden' };
    logger.error('jobs.action_failed', { code: error.code, action });
    return { status: 'error', error: 'errors.unknown' };
  }
  const r = data as Rpc;
  if (!r.ok) return { status: 'error', error: jobErrorKey(r.error) };
  revalidatePath('/jobs');
  revalidatePath(`/jobs/${jobId}`);
  return { status: 'success', message: `employer.jobs.done.${action}` };
}

export async function duplicateJob(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const jobId = formText(form, 'jobId', 64);
  if (!UUID.test(jobId)) return { status: 'error', error: 'employer.jobs.errors.notFound' };
  const { data, error } = await supabase.rpc('duplicate_job', { p_job: jobId });
  if (error) {
    return { status: 'error', error: isForbidden(error) ? 'employer.errors.forbidden' : 'errors.unknown' };
  }
  const r = data as Rpc;
  if (!r.ok) return { status: 'error', error: jobErrorKey(r.error) };
  revalidatePath('/jobs');
  redirect(`/jobs/${r.job_id}/edit?duplicated=1`);
}

export async function deleteJobDraft(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const jobId = formText(form, 'jobId', 64);
  if (!UUID.test(jobId)) return { status: 'error', error: 'employer.jobs.errors.notFound' };
  const { data, error } = await supabase.rpc('delete_job_draft', { p_job: jobId });
  if (error) {
    return { status: 'error', error: isForbidden(error) ? 'employer.errors.forbidden' : 'errors.unknown' };
  }
  const r = data as Rpc;
  if (!r.ok) return { status: 'error', error: jobErrorKey(r.error) };
  revalidatePath('/jobs');
  redirect('/jobs?deleted=1');
}

export async function setJobAssignees(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const jobId = formText(form, 'jobId', 64);
  const users = formList(form, 'assignees', 30).filter((u) => UUID.test(u));
  if (!UUID.test(jobId)) return { status: 'error', error: 'employer.jobs.errors.notFound' };
  const { data, error } = await supabase.rpc('set_job_assignees', { p_job: jobId, p_users: users });
  if (error) {
    return { status: 'error', error: isForbidden(error) ? 'employer.errors.forbidden' : 'errors.unknown' };
  }
  const r = data as Rpc;
  if (!r.ok) return { status: 'error', error: 'employer.jobs.errors.assignees' };
  revalidatePath(`/jobs/${jobId}`);
  return { status: 'success', message: 'employer.jobs.assigneesSaved' };
}

/** Withdraws the job's edit that is waiting for review (D-98); the live version stays. */
export async function withdrawJobRevision(_prev: FormState, form: FormData): Promise<FormState> {
  const supabase = await userClient();
  if (!supabase) return unavailable;
  const jobId = formText(form, 'jobId', 64);
  if (!UUID.test(jobId)) return { status: 'error', error: 'employer.jobs.errors.notFound' };
  const { data, error } = await supabase.rpc('withdraw_job_revision', { p_job: jobId });
  if (error) {
    return { status: 'error', error: isForbidden(error) ? 'employer.errors.forbidden' : 'errors.unknown' };
  }
  const r = data as Rpc;
  if (!r.ok) return { status: 'error', error: jobErrorKey(r.error) };
  revalidatePath('/jobs');
  revalidatePath(`/jobs/${jobId}`);
  return { status: 'success', message: 'employer.jobs.review.withdrawn' };
}
