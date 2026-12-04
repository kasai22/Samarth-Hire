'use server';

import { revalidatePath } from 'next/cache';
import { formText, type FormState } from '@/lib/forms';
import { reviewErrorKey } from '@/lib/job-revisions';
import { adminActionContext, isRefused } from '@/server/admin';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';

// D-98 decisions. admin_review_job_revision re-checks jobs.moderate (aal2), the job's state, D-16
// locks, conflicts and the publish rules, and audits the decision with the reason.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISIONS = ['approve', 'reject', 'clarify'] as const;

export async function reviewJobEdit(_prev: FormState, form: FormData): Promise<FormState> {
  const admin = await adminActionContext();
  if (isRefused(admin)) return admin;
  const supabase = await userClient();
  if (!supabase) return { status: 'error', error: 'shell.configRequired' };
  const id = formText(form, 'revisionId', 64);
  const decision = formText(form, 'decision', 10);
  const reason = formText(form, 'reason', 1000);
  const values = { decision, reason };
  if (!UUID.test(id)) return { status: 'error', error: 'admin.jobEdits.errors.notFound' };
  if (!(DECISIONS as readonly string[]).includes(decision)) {
    return { status: 'error', fields: { decision: 'validation.required' }, values };
  }
  if (decision !== 'approve' && reason.trim().length < 5) {
    return { status: 'error', fields: { reason: 'admin.jobEdits.errors.reasonRequired' }, values };
  }
  const { data, error } = await supabase.rpc('admin_review_job_revision', {
    p_revision: id,
    p_decision: decision,
    p_reason: reason || null,
  });
  if (error) {
    logger.error('admin.job_edit_review_failed', { code: error.code });
    return {
      status: 'error',
      error: error.code === '42501' ? 'admin.errors.forbidden' : 'errors.unknown',
      values,
    };
  }
  const r = data as { ok: boolean; error?: string; fields?: Record<string, string> };
  if (!r.ok) {
    if (r.error === 'validation') {
      return {
        status: 'error',
        fields: { reason: 'admin.jobEdits.errors.reasonRequired' },
        values,
      };
    }
    return { status: 'error', error: reviewErrorKey(r.error), values };
  }
  revalidatePath('/job-edits');
  revalidatePath(`/job-edits/${id}`);
  return { status: 'success', message: `admin.jobEdits.done.${decision}` };
}
