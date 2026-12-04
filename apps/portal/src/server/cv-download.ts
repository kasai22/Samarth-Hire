import 'server-only';
import { NextResponse } from 'next/server';
import { isUuid } from '@/lib/applicants';
import { isForbidden } from '@/lib/team';
import { logger } from './logger';
import { sameHostRedirect } from './same-host-redirect';
import { serviceClient, userClient } from './supabase';

/** Seconds a CV link stays valid (brief §9: short-lived, never public). */
export const CV_LINK_SECONDS = 60;

type Access = { ok: boolean; error?: string; path?: string; name?: string };

/** True when a browser POST comes from this same host (cross-site form posts are refused). */
export function sameOriginPost(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Employer CV download (POST, form field applicationId). The employer_cv_access RPC runs as the
 * signed-in employer: it checks that the candidate applied to one of the company's jobs that the
 * caller may see, rate-limits, and records the access in the audit and data-access logs. Only then
 * does the server sign a 60-second link to the private object. Employers never get storage access.
 */
export async function downloadCv(request: Request): Promise<NextResponse> {
  if (!sameOriginPost(request)) return new NextResponse(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  const id = form?.get('applicationId');
  if (!isUuid(id)) return sameHostRedirect('/applicants');
  const back = (code: string) => sameHostRedirect(`/applicants/${id}?cv=${code}`);

  const supabase = await userClient();
  if (!supabase) return back('error');
  const { data, error } = await supabase.rpc('employer_cv_access', { p_application: id });
  if (error) {
    if (isForbidden(error)) return sameHostRedirect('/login');
    logger.error('cv.access_failed', { code: error.code });
    return back('error');
  }
  const r = data as Access;
  if (!r.ok || !r.path) return back(r.error ?? 'error');

  const signed = await serviceClient()
    .storage.from('candidate-files')
    .createSignedUrl(r.path, CV_LINK_SECONDS, { download: r.name ?? true });
  if (signed.error || !signed.data?.signedUrl) {
    logger.error('cv.sign_failed', { code: signed.error?.name });
    return back('cv_unavailable');
  }
  const res = NextResponse.redirect(signed.data.signedUrl, 303);
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}
