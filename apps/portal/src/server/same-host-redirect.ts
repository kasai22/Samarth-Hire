import 'server-only';
import { NextResponse } from 'next/server';
import { isSameHostPath } from '@/lib/action-navigation';

/**
 * Redirect from a route handler to a path on the host the browser is on.
 *
 * Not `new URL(path, request.url)`: in a route handler `request.url` is built from the server's
 * bind address (e.g. http://localhost:3000), not from the Host header, so on the admin host it
 * sent the browser to the APP host (admin sign-out and admin email links landed on the employer
 * sign-in). A relative Location (RFC 9110 §10.2.2) is resolved by the browser against the URL it
 * actually requested, which keeps the host split (ARCHITECTURE §3) intact.
 */
export function sameHostRedirect(path: string, status: 303 | 307 = 303): NextResponse {
  if (!isSameHostPath(path)) throw new Error('sameHostRedirect: target must be a same-host path');
  return new NextResponse(null, { status, headers: { Location: path } });
}
