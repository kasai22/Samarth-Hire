// Public configuration bundled into the app. EXPO_PUBLIC_* values ship inside the APK, so only the
// Supabase URL and PUBLISHABLE key may appear here. A secret/service-role key is refused outright.
// Values must be read with static `process.env.EXPO_PUBLIC_…` references so Expo can inline them.

export type AppEnv = 'development' | 'preview' | 'production';

export type PublicConfig =
  | { configured: true; supabaseUrl: string; supabaseKey: string; appEnv: AppEnv }
  | { configured: false; reason: 'missing' | 'invalid_url' | 'secret_key'; appEnv: AppEnv };

function jwtRole(key: string): string | null {
  const payload = key.split('.')[1];
  if (!key.startsWith('eyJ') || !payload) return null;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as {
      role?: unknown;
    };
    return typeof json.role === 'string' ? json.role : null;
  } catch {
    return null;
  }
}

/** True only for the publishable key (sb_publishable_…) or the legacy anon JWT. */
export function isPublicSupabaseKey(key: string): boolean {
  return key.startsWith('sb_publishable_') || jwtRole(key) === 'anon';
}

export function parsePublicConfig(raw: {
  url?: string;
  key?: string;
  appEnv?: string;
}): PublicConfig {
  const appEnv: AppEnv =
    raw.appEnv === 'preview' || raw.appEnv === 'production' ? raw.appEnv : 'development';
  const url = raw.url?.trim();
  const key = raw.key?.trim();
  if (!url || !key) return { configured: false, reason: 'missing', appEnv };
  if (
    !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) &&
    !/^https?:\/\/(localhost|10\.0\.2\.2|127\.0\.0\.1)(:\d+)?\/?$/.test(url)
  ) {
    return { configured: false, reason: 'invalid_url', appEnv };
  }
  if (!isPublicSupabaseKey(key)) return { configured: false, reason: 'secret_key', appEnv };
  return { configured: true, supabaseUrl: url.replace(/\/$/, ''), supabaseKey: key, appEnv };
}

export const publicConfig: PublicConfig = parsePublicConfig({
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  key: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  appEnv: process.env.EXPO_PUBLIC_APP_ENV,
});

/**
 * Candidate sign-in through the MSG91 OTP widget (D-119). The widget id and widget token are public
 * by MSG91's design (they ship in every client); the MSG91 authkey never does: the token check runs
 * on the portal at `apiUrl`. All three must be set, or sign-in keeps using Supabase SMS codes.
 */
export type Msg91Config =
  | { enabled: true; widgetId: string; tokenAuth: string; apiUrl: string }
  | { enabled: false };

export function parseMsg91Config(raw: {
  widgetId?: string;
  tokenAuth?: string;
  apiUrl?: string;
}): Msg91Config {
  const widgetId = raw.widgetId?.trim();
  const tokenAuth = raw.tokenAuth?.trim();
  const apiUrl = raw.apiUrl?.trim().replace(/\/$/, '');
  if (!widgetId || !tokenAuth || !apiUrl) return { enabled: false };
  if (!/^[A-Za-z0-9]{8,64}$/.test(widgetId) || !/^[A-Za-z0-9]{8,64}$/.test(tokenAuth)) {
    return { enabled: false };
  }
  if (
    !/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(apiUrl) &&
    !/^http:\/\/(localhost|10\.0\.2\.2|127\.0\.0\.1)(:\d+)?$/.test(apiUrl)
  ) {
    return { enabled: false };
  }
  return { enabled: true, widgetId, tokenAuth, apiUrl };
}

export const msg91Config: Msg91Config = parseMsg91Config({
  widgetId: process.env.EXPO_PUBLIC_MSG91_WIDGET_ID,
  tokenAuth: process.env.EXPO_PUBLIC_MSG91_TOKEN_AUTH,
  apiUrl: process.env.EXPO_PUBLIC_API_URL,
});
