// The build-time check in app.config.ts that stops a preview or production build with a missing or
// wrong public configuration (it runs on EAS build machines only).
import { isPublishableKey, releaseConfigProblems } from '../../app.config';
import { isPublicSupabaseKey } from '@/lib/env';

const prod = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://prodref123.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_abc',
  EXPO_PUBLIC_APP_ENV: 'production',
};
const jwt = (role: string) =>
  `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.sig`;

describe('release build configuration', () => {
  it('accepts a production build on a hosted, non-development project', () => {
    expect(releaseConfigProblems('production', prod)).toEqual([]);
  });

  it('never blocks development builds', () => {
    expect(releaseConfigProblems('development', {})).toEqual([]);
  });

  it('refuses a release build with no Supabase configuration', () => {
    expect(releaseConfigProblems('production', { EXPO_PUBLIC_APP_ENV: 'production' })).toEqual([
      expect.stringContaining('must both be set'),
    ]);
  });

  it('refuses a secret key without printing it', () => {
    const problems = releaseConfigProblems('production', {
      ...prod,
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_DO_NOT_PRINT',
    });
    expect(problems).toEqual([expect.stringContaining('not a publishable key')]);
    expect(problems.join()).not.toContain('DO_NOT_PRINT');
  });

  it('refuses the development project in production, but allows it in preview', () => {
    const dev = { ...prod, EXPO_PUBLIC_SUPABASE_URL: 'https://sfxsorstymeppuheclem.supabase.co' };
    expect(releaseConfigProblems('production', dev)).toEqual([
      expect.stringContaining('development project'),
    ]);
    expect(releaseConfigProblems('preview', { ...dev, EXPO_PUBLIC_APP_ENV: 'preview' })).toEqual(
      [],
    );
  });

  it('refuses a local Supabase in any cloud build', () => {
    const local = { ...prod, EXPO_PUBLIC_SUPABASE_URL: 'http://10.0.2.2:54321' };
    expect(releaseConfigProblems('production', local)).toEqual([
      expect.stringContaining('https://<project-ref>.supabase.co'),
    ]);
    expect(
      releaseConfigProblems('preview', { ...local, EXPO_PUBLIC_APP_ENV: 'preview' }),
    ).toHaveLength(1);
  });

  it('requires the environment label to match the build', () => {
    expect(
      releaseConfigProblems('production', { ...prod, EXPO_PUBLIC_APP_ENV: 'development' }),
    ).toEqual([expect.stringContaining('set it to "production"')]);
    expect(
      releaseConfigProblems('production', { ...prod, EXPO_PUBLIC_APP_ENV: undefined }),
    ).toHaveLength(1);
  });

  it('judges keys exactly as the app does at run time', () => {
    for (const key of [
      'sb_publishable_abc',
      'sb_secret_abc',
      jwt('anon'),
      jwt('service_role'),
      'eyJ.not-json.sig',
      'random',
    ]) {
      expect(isPublishableKey(key)).toBe(isPublicSupabaseKey(key));
    }
  });
});
