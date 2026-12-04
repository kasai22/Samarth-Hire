// Payment provider webhook (app host only; the admin host 404s every non-admin API). The raw body is
// verified against the provider's webhook secret before anything is stored or changed.
import { processWebhook } from '@/server/payments';

export const dynamic = 'force-dynamic';

const MAX_BODY = 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  if (raw.length > MAX_BODY) return Response.json({ error: 'too_large' }, { status: 413 });
  const r = await processWebhook(
    raw,
    request.headers.get('x-razorpay-signature'),
    request.headers.get('x-razorpay-event-id'),
  );
  return Response.json({ result: r.result }, { status: r.status, headers: { 'cache-control': 'no-store' } });
}
