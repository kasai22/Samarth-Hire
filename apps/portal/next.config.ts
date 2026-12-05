import type { NextConfig } from 'next';

// Security headers for every response. The nonce-based Content-Security-Policy is set per request
// by src/proxy.ts (src/lib/csp.ts); HSTS is sent by the hosting platform on the production domains.
const securityHeaders = [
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
