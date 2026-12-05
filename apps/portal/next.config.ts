import type { NextConfig } from 'next';

// Security headers for every response. The nonce-based Content-Security-Policy is set per request
// by src/proxy.ts (src/lib/csp.ts). HSTS is sent by the app as well as the host, so it holds on any
// platform; browsers ignore it over plain http (local development). It covers only the host that
// sends it: adding includeSubDomains or preload is a domain-owner decision (DEPLOYMENT.md).
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self)' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  // D-58: the portal is an authenticated, per-request app (session + cookie locale on <html lang>),
  // so Cache Components / Partial Prefetching are not enabled.
  transpilePackages: ['@samarth/shared', '@samarth/design-tokens', '@samarth/i18n'],
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
