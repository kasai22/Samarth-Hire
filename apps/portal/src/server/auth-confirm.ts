import 'server-only';
import type { NextRequest, NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { isSameHostPath } from '@/lib/action-navigation';
import { safeNext } from '@/lib/forms';
import { logger } from './logger';
import { sameHostRedirect } from './same-host-redirect';
import { userClient } from './supabase';

const EMAIL_LINK_TYPES: readonly EmailOtpType[] = [
  'signup',
  'email',
  'recovery',
  'invite',
  'magiclink',
  'email_change',
];

/**
 * Completes a Supabase email link (sign-up confirmation, password recovery, admin invite) on the
 * host it was opened on, so the session cookie lands on that host only. Supports token-hash links
 * (recommended email templates) and PKCE `code` links. Never redirects off-site.
 */
export async function confirmEmailLink(request: NextRequest): Promise<NextResponse> {
  const url = request.nextUrl;
  const next = safeNext(url.searchParams.get('next'), '/');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type') as EmailOtpType | null;
  const code = url.searchParams.get('code');
  const fail = () => sameHostRedirect('/login?error=link_expired');

  const supabase = await userClient();
  if (!supabase) return fail();
  let error: { code?: string } | null = null;
  if (tokenHash && type && EMAIL_LINK_TYPES.includes(type)) {
    ({ error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash }));
  } else if (code) {
    ({ error } = await supabase.auth.exchangeCodeForSession(code));
  } else {
    return fail();
  }
  if (error) {
    logger.warn('auth.email_link_failed', { code: error.code, type });
    return fail();
  }
  return sameHostRedirect(isSameHostPath(next) ? next : '/');
}
