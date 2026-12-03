// Liveness probe. Reveals nothing about configuration or dependencies.
export function GET() {
  return Response.json({ status: 'ok' }, { headers: { 'cache-control': 'no-store' } });
}
