import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { gateFor, sessionUserFromClaims, type SessionUser } from '@/lib/session';
import { userClient } from './supabase';

/**
 * Data Access Layer entry point: the verified current user for this request (memoised per request).
 * Authorisation decisions in pages use this; the database enforces the same rules with RLS.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data) return null;
  return sessionUserFromClaims(data.claims as Record<string, unknown>);
});

export async function requireEmployer(): Promise<Extract<SessionUser, { kind: 'employer' }>> {
  const user = await getSessionUser();
  const gate = gateFor('employer', user);
  if (gate) redirect('/login');
  return user as Extract<SessionUser, { kind: 'employer' }>;
}

/** Admin pages: active admin with an MFA (aal2) session. Paths are admin-host paths. */
export async function requireAdmin(): Promise<Extract<SessionUser, { kind: 'admin' }>> {
  const user = await getSessionUser();
  const gate = gateFor('admin', user);
  if (gate === 'mfa') redirect('/mfa');
  if (gate) redirect('/login');
  return user as Extract<SessionUser, { kind: 'admin' }>;
}
