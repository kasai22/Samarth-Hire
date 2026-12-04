import 'server-only';
import type { NextResponse } from 'next/server';
import { sameHostRedirect } from './same-host-redirect';
import { userClient } from './supabase';

/** Ends the session on the current surface and returns to that surface's sign-in page. */
export async function logout(): Promise<NextResponse> {
  const supabase = await userClient();
  if (supabase) await supabase.auth.signOut({ scope: 'local' });
  // /login on the host the browser is on: employer sign-in on the app host, admin on the admin host.
  return sameHostRedirect('/login');
}
