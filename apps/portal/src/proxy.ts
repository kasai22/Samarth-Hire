import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { buildCsp, makeNonce } from '@/lib/csp';
import { readPublicEnv } from '@/lib/env';
import {
  authCookieName,
  NOT_FOUND_PATH,
  REQUEST_ID_HEADER,
  routeFor,
  SURFACE_HEADER,
  surfaceForHost,
} from '@/lib/hosts';

// Runs before every page/API request (ARCHITECTURE §3):
//  1. host split — admin pages only on the admin host, employer pages only on the app host;
//  2. tells server code which surface it is rendering (x-samarth-surface, never client-supplied);
//  3. refreshes the Supabase session cookie. Authorisation itself happens in the Data Access
//     Layer (src/server/auth.ts) and in the database (RLS), not here.
export async function proxy(request: NextRequest) {
  const env = readPublicEnv();
  const surface = surfaceForHost(request.headers.get('host'), env.NEXT_PUBLIC_ADMIN_ORIGIN);
  const decision = routeFor(surface, request.nextUrl.pathname);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(SURFACE_HEADER, surface); // overwrites any client-sent value
  // Correlation id for logs and the audit trail (D-91); never taken from the client.
  requestHeaders.set(REQUEST_ID_HEADER, crypto.randomUUID());
  // Per-request CSP nonce: Next reads it from the request header and stamps its inline scripts.
  const csp = buildCsp({
    nonce: makeNonce(),
    supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
    surface,
    dev: process.env.NODE_ENV === 'development',
    https: request.nextUrl.protocol === 'https:',
  });
  requestHeaders.set('content-security-policy', csp);

  const withCsp = (r: NextResponse) => {
    r.headers.set('content-security-policy', csp);
    return r;
  };

  if (decision.kind === 'notFound') {
    const url = request.nextUrl.clone();
    url.pathname = NOT_FOUND_PATH;
    return withCsp(NextResponse.rewrite(url, { request: { headers: requestHeaders } }));
  }

  const build = () => {
    if (decision.kind === 'rewrite') {
      const url = request.nextUrl.clone();
      url.pathname = decision.pathname;
      return withCsp(NextResponse.rewrite(url, { request: { headers: requestHeaders } }));
    }
    return withCsp(NextResponse.next({ request: { headers: requestHeaders } }));
  };
  let response = build();

  if (env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    const supabase = createServerClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      {
        cookieOptions: {
          name: authCookieName(surface),
          sameSite: 'lax',
          // No browser code reads the session (there is no client-side Supabase client in the portal),
          // so scripts never need it: HttpOnly keeps tokens out of reach of any injected script.
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
        },
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll: (list) => {
            // Make refreshed tokens visible to this request's server code, then to the browser.
            for (const { name, value } of list) request.cookies.set(name, value);
            requestHeaders.set('cookie', request.cookies.toString());
            response = build();
            for (const { name, value, options } of list) response.cookies.set(name, value, options);
          },
        },
      },
    );
    // Validates the JWT and refreshes an expiring session; result is not used for authorisation here.
    await supabase.auth.getClaims();
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico|woff2?)$).*)',
  ],
};
