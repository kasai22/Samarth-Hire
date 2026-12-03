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
