// Scheduler entry point (S8): delivers queued pushes. Call every minute with
// `Authorization: Bearer $CRON_SECRET` (Vercel Cron, or pg_cron + pg_net). Off when the secret is unset.
import { timingSafeEqual } from 'node:crypto';
import { parseServerEnv } from '@/lib/env';
import { adapters } from '@/server/adapters';
import { logger } from '@/server/logger';
import { dispatchPush, type ClaimedPush, type PushResult } from '@/server/push-dispatch';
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
  const push = adapters().push;
  if (push.name !== 'expo') {
    // Never mark anything as sent without a real provider.
    return Response.json({ push: 'not_configured' }, { status: 503 });
  }
  const db = serviceClient();
  try {
    const result = await dispatchPush(
      {
        async claim(limit) {
          const { data, error } = await db.rpc('claim_push_outbox', { p_limit: limit });
          if (error) throw new Error(`claim_push_outbox: ${error.code}`);
          return (data ?? []) as ClaimedPush[];
        },
        async complete(results: PushResult[]) {
          const { error } = await db.rpc('complete_push_outbox', { p_results: results });
          if (error) throw new Error(`complete_push_outbox: ${error.code}`);
        },
      },
      push,
    );
    logger.info('jobs.push', result);
    return Response.json({ push: result }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    logger.error('jobs.push_failed', { error });
    return Response.json({ error: 'failed' }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
