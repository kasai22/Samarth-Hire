// Pure session-claim interpretation (unit-tested). The claims come from a JWT verified by
// supabase.auth.getClaims(); role claims are added by public.custom_access_token_hook from the
// database, never from client-editable metadata.
import { ADMIN_ROLES, type AdminRole } from '@samarth/shared';

export type SessionUser =
  | { kind: 'employer'; userId: string }
  | { kind: 'admin'; userId: string; adminRole: AdminRole; mfa: boolean }
  | { kind: 'other'; userId: string };

export function sessionUserFromClaims(
  claims: Record<string, unknown> | null | undefined,
): SessionUser | null {
  if (!claims || typeof claims.sub !== 'string') return null;
  if (claims.account_status !== 'active') return null;
  const userId = claims.sub;
  if (claims.user_role === 'employer') return { kind: 'employer', userId };
  if (claims.user_role === 'admin' && ADMIN_ROLES.includes(claims.admin_role as AdminRole)) {
    return {
      kind: 'admin',
      userId,
      adminRole: claims.admin_role as AdminRole,
      mfa: claims.aal === 'aal2',
    };
  }
  return { kind: 'other', userId };
}

/** Where an unauthorised request should go. `null` means it may proceed. */
export function gateFor(
  area: 'employer' | 'admin',
  user: SessionUser | null,
): null | 'sign-in' | 'mfa' | 'wrong-role' {
  if (!user) return 'sign-in';
  if (area === 'employer') return user.kind === 'employer' ? null : 'wrong-role';
  if (user.kind !== 'admin') return 'wrong-role';
  return user.mfa ? null : 'mfa';
}
