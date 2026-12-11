// MSG91 widget sign-in, step 4 (D-119): after asking Supabase Auth for a phone OTP, the candidate
// app presents the same { phone, accessToken } and receives the OTP the Send SMS hook kept for it,
// once. 404 not_ready while nothing has been captured yet.
import { claimBridge } from '@/server/otp-bridge';
import { logger } from '@/server/logger';
import { bridgeConfig, readJson, reply } from '../shared';

export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const config = bridgeConfig();
  if (!config) return reply({ status: 503, body: { error: 'not_configured' } });
  return reply(await claimBridge({ db: config.db, log: logger }, await readJson(request)));
}
