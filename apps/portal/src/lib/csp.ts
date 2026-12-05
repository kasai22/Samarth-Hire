// Content-Security-Policy (pure; built per request by the proxy). Scripts need this request's nonce;
// 'strict-dynamic' lets a nonce'd script load others (Next's chunks, Razorpay Checkout on the app
// host). Styles allow inline attributes: React renders style="" for bar widths and the like, and
// style attributes cannot carry a nonce. Nothing may frame the portal.
export interface CspOptions {
  nonce: string;
  supabaseUrl?: string | null;
  surface: 'app' | 'admin';
  dev: boolean;
  https: boolean;
}

const RAZORPAY = {
  frame: ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
  connect: ['https://api.razorpay.com', 'https://lumberjack.razorpay.com'],
  img: ['https://*.razorpay.com'],
};

export function buildCsp(o: CspOptions): string {
  let supabase: string[] = [];
  if (o.supabaseUrl) {
    try {
      const u = new URL(o.supabaseUrl);
      supabase = [u.origin, `${u.protocol === 'https:' ? 'wss' : 'ws'}://${u.host}`];
    } catch {
      supabase = [];
    }
  }
  const pay = o.surface === 'app';
  const d: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", `'nonce-${o.nonce}'`, "'strict-dynamic'", ...(o.dev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', ...supabase.slice(0, 1), ...(pay ? RAZORPAY.img : [])],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", ...supabase, ...(pay ? RAZORPAY.connect : [])],
    'frame-src': pay ? RAZORPAY.frame : ["'none'"],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  const parts = Object.entries(d).map(([k, v]) => `${k} ${v.join(' ')}`);
  if (o.https) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

/** 128 random bits, base64. */
export function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
