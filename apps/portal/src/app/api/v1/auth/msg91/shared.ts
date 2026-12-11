// Shared plumbing for the MSG91 widget sign-in bridge routes (arm, claim). See server/otp-bridge.ts.
import { parseServerEnv, readPublicEnv } from '@/lib/env';
import type { BridgeResponse } from '@/server/otp-bridge';
import { serviceClient } from '@/server/supabase';

const MAX_BODY = 8_192;

export const reply = (r: BridgeResponse): Response =>
  Response.json(r.body, { status: r.status, headers: { 'cache-control': 'no-store' } });

/** The authkey and service access, or null when widget sign-in is not configured here. */
export function bridgeConfig(): { authKey: string; db: ReturnType<typeof serviceClient> } | null {
  const env = parseServerEnv(process.env);
  const authKey = env.MSG91_AUTHKEY ?? env.MSG91_AUTH_KEY;
  if (!authKey || !env.SUPABASE_SERVICE_ROLE_KEY || !readPublicEnv().NEXT_PUBLIC_SUPABASE_URL) return null;
  return { authKey, db: serviceClient() };
}

/** The JSON body, or undefined when it is missing, too large or not JSON. */
export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_BODY) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
