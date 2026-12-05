import 'server-only';
import { NextResponse } from 'next/server';
import { isUuid, rpcErrorCode } from '@/lib/admin-ops';
import { CV_LINK_SECONDS, sameOriginPost } from './cv-download';
import { logger } from './logger';
import { sameHostRedirect } from './same-host-redirect';
import { serviceClient, userClient } from './supabase';

type RpcResult = { ok: boolean; error?: string; fields?: Record<string, string> };

const noStore = (res: NextResponse) => {
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
};

/**
 * Admin CV access (POST: fileId, candidateId, reason ≥ 10 characters). admin_cv_access runs as the
 * signed-in Admin (aal2, candidates.read), rate-limits and records the access and its reason; only
 * then is a 60-second link to the private object signed. Admins never get storage access.
 */
export async function adminCvDownload(request: Request): Promise<NextResponse> {
  if (!sameOriginPost(request)) return new NextResponse(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  const fileId = form?.get('fileId');
  const candidateId = form?.get('candidateId');
  const reason = String(form?.get('reason') ?? '').trim().slice(0, 500);
  if (!isUuid(candidateId)) return sameHostRedirect('/candidates');
  const back = (code: string) => sameHostRedirect(`/candidates/${candidateId}?error=${code}`);
  if (!isUuid(fileId)) return back('invalid_request');

  const supabase = await userClient();
  if (!supabase) return back('unavailable');
  const { data, error } = await supabase.rpc('admin_cv_access', { p_file: fileId, p_reason: reason });
  if (error) {
    if (error.code === '42501') return back('forbidden');
    logger.error('admin.cv_access_failed', { code: error.code });
    return back('unknown');
  }
  const r = data as RpcResult & { path?: string; name?: string };
  if (!r.ok || !r.path) return back(rpcErrorCode(r));

  const signed = await serviceClient()
    .storage.from('candidate-files')
    .createSignedUrl(r.path, CV_LINK_SECONDS, { download: r.name ?? true });
  if (signed.error || !signed.data?.signedUrl) {
    logger.error('admin.cv_sign_failed', { code: signed.error?.name });
    return back('cv_unavailable');
  }
  return noStore(NextResponse.redirect(signed.data.signedUrl, 303));
}

/**
 * Personal-data copy for an access (export) request (POST: id). The RPC checks data_requests.manage
 * at aal2 and verified identity, and logs the export; the file is sent once, never stored.
 */
export async function adminDataExport(request: Request): Promise<NextResponse> {
  if (!sameOriginPost(request)) return new NextResponse(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  const id = form?.get('id');
  if (!isUuid(id)) return sameHostRedirect('/data-requests');
  const back = (code: string) => sameHostRedirect(`/data-requests/${id}?error=${code}`);

  const supabase = await userClient();
  if (!supabase) return back('unavailable');
  const { data, error } = await supabase.rpc('admin_data_request_export', { p_request: id });
  if (error) {
    if (error.code === '42501') return back('forbidden');
    logger.error('admin.data_export_failed', { code: error.code });
    return back('unknown');
  }
  const r = data as RpcResult & { document?: unknown };
  if (!r.ok || !r.document) return back(rpcErrorCode(r));
  const res = new NextResponse(JSON.stringify(r.document, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="samarth-personal-data-${id}.json"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
  return noStore(res);
}
