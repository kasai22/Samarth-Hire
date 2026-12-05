import 'server-only';
import { cookies, headers } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { authCookieName, REQUEST_ID_HEADER, SURFACE_HEADER, type Surface } from '@/lib/hosts';
import { parseServerEnv, readPublicEnv } from '@/lib/env';

/** Which surface (employer app or admin console) is rendering this request. Set by the proxy. */
export async function currentSurface(): Promise<Surface> {
  return (await headers()).get(SURFACE_HEADER) === 'admin' ? 'admin' : 'app';
}

/**
 * Per-request Supabase client acting AS the signed-in user (anon key + user JWT), so every query
 * is subject to RLS. Returns null when Supabase is not configured in this environment.
 */
export async function userClient(): Promise<SupabaseClient | null> {
  const env = readPublicEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  const store = await cookies();
  const surface = await currentSurface();
  const requestId = (await headers()).get(REQUEST_ID_HEADER);
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    // The database stores this with every audit entry (D-91).
    global: { headers: requestId ? { [REQUEST_ID_HEADER]: requestId } : {} },
    // Host-only cookies (no Domain attribute) with a per-surface name: sessions never cross hosts.
    cookieOptions: {
      name: authCookieName(surface),
      sameSite: 'lax',
      // No browser code reads the session (there is no client-side Supabase client in the portal),
      // so scripts never need it: HttpOnly keeps tokens out of reach of any injected script.
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Components cannot set cookies; the proxy refreshes the session instead.
        }
      },
    },
  });
}

/**
 * Service-role client: bypasses RLS. Only for trusted server operations (payments, webhooks,
 * notifications, admin RPCs that log access). Never imported by client code ('server-only').
 */
export function serviceClient(): SupabaseClient {
  const pub = readPublicEnv();
  const env = parseServerEnv(process.env);
  if (!pub.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Supabase service access is not configured (SUPABASE_SERVICE_ROLE_KEY)');
  }
  return createClient(pub.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
