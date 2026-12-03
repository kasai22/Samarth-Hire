import { isPublicSupabaseKey, parsePublicConfig } from './env';

const jwt = (role: string) =>
  `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.sig`;

describe('public Supabase configuration', () => {
  it('accepts the publishable key and the legacy anon JWT', () => {
    expect(isPublicSupabaseKey('sb_publishable_abc123')).toBe(true);
    expect(isPublicSupabaseKey(jwt('anon'))).toBe(true);
  });

  it('refuses secret and service-role keys so they can never be bundled', () => {
    expect(isPublicSupabaseKey('sb_secret_abc123')).toBe(false);
    expect(isPublicSupabaseKey(jwt('service_role'))).toBe(false);
    const cfg = parsePublicConfig({ url: 'https://abc.supabase.co', key: 'sb_secret_x' });
    expect(cfg).toMatchObject({ configured: false, reason: 'secret_key' });
  });

  it('reports missing or malformed values instead of crashing', () => {
    expect(parsePublicConfig({})).toMatchObject({ configured: false, reason: 'missing' });
    expect(parsePublicConfig({ url: 'sb_publishable_x', key: 'sb_publishable_x' })).toMatchObject({
      configured: false,
      reason: 'invalid_url',
    });
  });

  it('builds a config for a valid hosted project', () => {
    expect(
      parsePublicConfig({
        url: 'https://abc.supabase.co/',
        key: 'sb_publishable_x',
        appEnv: 'preview',
      }),
    ).toEqual({
      configured: true,
      supabaseUrl: 'https://abc.supabase.co',
      supabaseKey: 'sb_publishable_x',
      appEnv: 'preview',
    });
  });
});
