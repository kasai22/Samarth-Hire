// Navigation after an admin-host server action (pure, unit-tested).
//
// Why admin actions do not call redirect(): Next.js pre-renders a server action's redirect target
// on the server by fetching it from the server's own bind origin (e.g. http://localhost:3000) and
// forwarding the request headers. Node's fetch replaces the forwarded Host header with the URL's
// host, so the proxy sees the APP host and renders the employer surface: an admin redirected to
// /mfa got the employer catch-all, which sent them back to /login. Admin-host actions therefore
// return { status: 'redirect', to } and the browser navigates itself, so the request reaches the
// proxy with the real admin Host header and the host split (ARCHITECTURE §3, D-53) is applied.
import type { FormState } from './forms';
import type { gateFor } from './session';

/**
 * True for a same-host absolute path such as `/mfa` or `/rewards?done=approve`. Rejects absolute
 * and protocol-relative URLs (`https://…`, `//evil`, `/\evil`) so a target can never leave the host.
 */
export function isSameHostPath(to: unknown): to is string {
  if (typeof to !== 'string' || to.length === 0 || to.length > 2000) return false;
  if (!to.startsWith('/') || to.startsWith('//')) return false;
  // Control characters and backslashes (`/\evil` is read as `//evil`) never appear in our targets.
  if (/[\u0000-\u001f\u007f\\]/.test(to)) return false;
  try {
    const base = new URL('http://same-host.invalid');
    const url = new URL(to, base);
    return url.origin === base.origin;
  } catch {
    return false;
  }
}

/** Form state telling the browser to navigate to `to` on the current host. */
export function navigateTo(to: string): Extract<FormState, { status: 'redirect' }> {
  if (!isSameHostPath(to)) throw new Error('navigateTo: target must be a same-host path');
  return { status: 'redirect', to };
}

/** Admin-host path for an admin access gate, or null when the admin may proceed. */
export function adminGatePath(gate: ReturnType<typeof gateFor>): '/mfa' | '/login' | null {
  if (gate === null) return null;
  return gate === 'mfa' ? '/mfa' : '/login';
}

/** The navigation target carried by a form state, if it is a safe same-host path. */
export function navigationTarget(state: FormState): string | null {
  return state.status === 'redirect' && isSameHostPath(state.to) ? state.to : null;
}
