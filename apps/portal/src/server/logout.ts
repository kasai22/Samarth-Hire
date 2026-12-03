import 'server-only';
import { NextResponse } from 'next/server';
import { userClient } from './supabase';

/** Ends the session on the current surface and returns to that surface's sign-in page. */
export async function logout(request: Request): Promise<NextResponse> {
  const supabase = await userClient();
  if (supabase) await supabase.auth.signOut({ scope: 'local' });
  // Relative to the public URL: /login on the app host, admin /login on the admin host.
  return NextResponse.redirect(new URL('/login', request.url), 303);
}
