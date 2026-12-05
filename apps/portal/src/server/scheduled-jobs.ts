import 'server-only';
// Scheduled work run by /api/v1/internal/run-jobs (every minute). Each task is independent: one
// failing or not being configured never stops the others, and nothing is reported as done unless
// it was. Database housekeeping (job/order/credit expiry, job alerts, reward unlocks, delayed-webhook
// flags) runs inside Postgres on pg_cron; this runner reports whether those jobs are healthy.
import type { Adapters } from './adapters';
import { dispatchPush, type ClaimedPush, type PushResult } from './push-dispatch';
import { reconcilePayments, reconcileRefunds, type RpcClient } from './reconcile';

export type TaskOutcome =
  | { status: 'ok'; result: unknown }
  | { status: 'not_configured'; reason: string }
  | { status: 'error'; error: string };

export const JOB_TASKS = ['push', 'payments', 'refunds', 'cron'] as const;
export type JobTask = (typeof JOB_TASKS)[number];

const errorText = (e: unknown) => (e instanceof Error ? e.message : 'error').slice(0, 120);

export async function runTask(task: JobTask, db: RpcClient, a: Pick<Adapters, 'push' | 'payments'>): Promise<TaskOutcome> {
  try {
    switch (task) {
      case 'push': {
        // Never mark anything as sent without a real provider.
        if (a.push.name !== 'expo') return { status: 'not_configured', reason: 'PUSH_PROVIDER is console' };
        const result = await dispatchPush(
          {
            async claim(limit) {
              const { data, error } = await db.rpc('claim_push_outbox', { p_limit: limit });
              if (error) throw new Error(`claim_push_outbox:${error.code}`);
              return (data ?? []) as ClaimedPush[];
            },
            async complete(results: PushResult[]) {
              const { error } = await db.rpc('complete_push_outbox', { p_results: results });
              if (error) throw new Error(`complete_push_outbox:${error.code}`);
            },
          },
          a.push,
        );
        return { status: 'ok', result };
      }
      case 'payments':
        return { status: 'ok', result: await reconcilePayments(db, a.payments) };
      case 'refunds':
        return { status: 'ok', result: await reconcileRefunds(db, a.payments) };
      case 'cron': {
        const { data, error } = await db.rpc('scheduled_jobs_status');
        if (error) throw new Error(`scheduled_jobs_status:${error.code}`);
        const s = data as { pg_cron: boolean; jobs: { name: string; active: boolean; last_status: string | null }[] };
        if (!s.pg_cron) return { status: 'not_configured', reason: 'pg_cron is not installed' };
        const failing = s.jobs.filter((j) => !j.active || j.last_status === 'failed').map((j) => j.name);
        return failing.length ? { status: 'error', error: `unhealthy:${failing.join(',')}` } : { status: 'ok', result: { jobs: s.jobs.length } };
      }
    }
  } catch (e) {
    return { status: 'error', error: errorText(e) };
  }
}

export async function runJobs(
  db: RpcClient,
  a: Pick<Adapters, 'push' | 'payments'>,
  tasks: readonly JobTask[] = JOB_TASKS,
): Promise<Record<JobTask, TaskOutcome>> {
  const out = {} as Record<JobTask, TaskOutcome>;
  for (const t of tasks) out[t] = await runTask(t, db, a);
  return out;
}
