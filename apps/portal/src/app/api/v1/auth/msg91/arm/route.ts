// MSG91 widget sign-in, step 2 (D-119): the candidate app sends { phone, accessToken } after MSG91
// verified the code. The token is checked with MSG91 on this server; only a number MSG91 confirms
// is armed. Off (503) unless the MSG91 authkey and Supabase service access are configured.
import { armBridge } from '@/server/otp-bridge';
import { logger } from '@/server/logger';
import { bridgeConfig, readJson, reply } from '../shared';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const config = bridgeConfig();
  if (!config) return reply({ status: 503, body: { error: 'not_configured' } });
  return reply(await armBridge({ ...config, log: logger }, await readJson(request)));
}
