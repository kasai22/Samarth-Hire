// Scheduler entry point: call every minute with `Authorization: Bearer $CRON_SECRET` (Vercel Cron,
// or pg_cron + pg_net). Off (404) when the secret is unset. `?task=push` runs one task only.
// Answers 200 when every task is ok or not configured, 500 when any task failed (so the scheduler
// shows it), with the per-task outcome in the body. No personal data is returned or logged.
import { timingSafeEqual } from 'node:crypto';
import { parseServerEnv } from '@/lib/env';
import { adapters } from '@/server/adapters';
import { JOB_TASKS, runJobs, type JobTask } from '@/server/scheduled-jobs';
import { logger } from '@/server/logger';
import { serviceClient } from '@/server/supabase';

export const dynamic = 'force-dynamic';

function authorised(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith('Bearer ')) return false;
  const given = Buffer.from(header.slice(7));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function run(request: Request): Promise<Response> {
  const env = parseServerEnv(process.env);
  if (!authorised(request.headers.get('authorization'), env.CRON_SECRET)) {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }
  const only = new URL(request.url).searchParams.get('task');
  if (only && !(JOB_TASKS as readonly string[]).includes(only)) {
    return Response.json({ error: 'unknown_task' }, { status: 400 });
  }
  const tasks: readonly JobTask[] = only ? [only as JobTask] : JOB_TASKS;
  const result = await runJobs(serviceClient(), adapters(), tasks);
  const failed = Object.entries(result).filter(([, o]) => o.status === 'error');
  for (const [task, o] of Object.entries(result)) {
    if (o.status === 'error') {
      logger.error('jobs.task_failed', { job: task, error: o.error });
      adapters().errors.capture(new Error(`job ${task} failed: ${o.error}`), { job: task });
    } else logger.info('jobs.task', { job: task, status: o.status });
  }
  return Response.json(result, { status: failed.length ? 500 : 200, headers: { 'cache-control': 'no-store' } });
}

export const GET = run;
export const POST = run;
