// Host split (ARCHITECTURE §3, D-53): the employer portal and the admin console are served from
// different hosts so their cookies are never shared. Admin pages live under /admin internally and
// are reachable ONLY through the admin host; everything else is reachable only on the app host.

export type Surface = 'app' | 'admin';

export type RouteDecision =
  { kind: 'next' } | { kind: 'rewrite'; pathname: string } | { kind: 'notFound' };

/**
 * Internal path that can never match a route (`_` folders are private in the App Router, and it
 * has two segments so no dynamic `[section]` route catches it): Next renders not-found with 404.
 */
export const NOT_FOUND_PATH = '/_samarth/not-found';

function hostname(hostOrOrigin: string): string {
  const raw = hostOrOrigin.includes('://') ? new URL(hostOrOrigin).host : hostOrOrigin;
  return raw.replace(/:\d+$/, '').toLowerCase();
}

export function surfaceForHost(host: string | null | undefined, adminOrigin: string): Surface {
  if (!host) return 'app';
  return hostname(host) === hostname(adminOrigin) ? 'admin' : 'app';
}

const isUnder = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

const SHARED_PATHS = ['/api/health'];

export function routeFor(surface: Surface, pathname: string): RouteDecision {
  if (SHARED_PATHS.some((p) => isUnder(pathname, p))) return { kind: 'next' };

  if (surface === 'app') {
    if (isUnder(pathname, '/admin') || isUnder(pathname, '/api/v1/admin')) {
      return { kind: 'notFound' };
    }
    return { kind: 'next' };
  }

  // Admin host.
  if (isUnder(pathname, '/api/v1/admin')) return { kind: 'next' };
  if (isUnder(pathname, '/api')) return { kind: 'notFound' };
  // Requests that already carry the internal prefix are refused (one canonical URL per page).
  if (isUnder(pathname, '/admin')) return { kind: 'notFound' };
  return { kind: 'rewrite', pathname: pathname === '/' ? '/admin' : `/admin${pathname}` };
}

/** Distinct auth cookie names per surface: defence in depth on top of host-only cookies. */
export function authCookieName(surface: Surface): string {
  return surface === 'admin' ? 'sam-admin-auth' : 'sam-app-auth';
}

/** Header the proxy sets so server code knows which surface rendered the request. */
export const SURFACE_HEADER = 'x-samarth-surface';

/** Per-request correlation id set by the proxy and forwarded to Supabase (audit_log.request_id). */
export const REQUEST_ID_HEADER = 'x-request-id';
