// app.config.ts: the build-time check that stops a preview or production build with a missing or
// wrong public configuration (it runs on EAS build machines only), and the per-variant config.
import type { ConfigContext } from 'expo/config';

import appJson from '../../app.json';
import appConfig, { isPublishableKey, releaseConfigProblems, sentryPlugin } from '../../app.config';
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

  it('needs all three MSG91 widget values or none, with an https portal', () => {
    const msg91 = {
      EXPO_PUBLIC_MSG91_WIDGET_ID: '366c6b6c4e4d363635373437',
      EXPO_PUBLIC_MSG91_TOKEN_AUTH: 'publicWidgetToken01',
      EXPO_PUBLIC_API_URL: 'https://app.example.in',
    };
    expect(releaseConfigProblems('production', { ...prod, ...msg91 })).toEqual([]);
    expect(
      releaseConfigProblems('production', { ...prod, ...msg91, EXPO_PUBLIC_API_URL: '' }),
    ).toEqual([expect.stringContaining('must be set together')]);
    expect(
      releaseConfigProblems('production', {
        ...prod,
        ...msg91,
        EXPO_PUBLIC_API_URL: 'http://10.0.2.2:3000',
      }),
    ).toEqual([expect.stringContaining('https://')]);
    expect(
      releaseConfigProblems('preview', {
        ...prod,
        ...msg91,
        EXPO_PUBLIC_APP_ENV: 'preview',
        EXPO_PUBLIC_MSG91_TOKEN_AUTH: 'not a token',
      }),
    ).toEqual([expect.stringContaining('EXPO_PUBLIC_MSG91_TOKEN_AUTH')]);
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

describe('per-variant config', () => {
  const resolve = (variant: string) => {
    const before = process.env.APP_VARIANT;
    process.env.APP_VARIANT = variant;
    try {
      return appConfig({ config: appJson.expo } as unknown as ConfigContext);
    } finally {
      if (before === undefined) delete process.env.APP_VARIANT;
      else process.env.APP_VARIANT = before;
    }
  };
  const devClient = (variant: string) =>
    resolve(variant).plugins?.find((p) => (Array.isArray(p) ? p[0] : p) === 'expo-dev-client');

  it('keeps the dev-client scheme only in development builds', () => {
    expect(devClient('development')).toBe('expo-dev-client');
    expect(devClient('preview')).toEqual(['expo-dev-client', { addGeneratedScheme: false }]);
    expect(devClient('production')).toEqual(['expo-dev-client', { addGeneratedScheme: false }]);
  });

  it('gives each variant its own package and scheme', () => {
    expect(resolve('production')).toMatchObject({
      name: 'Samarth Hire',
      scheme: 'samarth',
      android: { package: 'samarth.hire.app' },
    });
    expect(resolve('preview').android?.package).toBe('samarth.hire.app.preview');
  });
});

describe('crash reporting configuration', () => {
  it('accepts a missing or well-formed Sentry DSN and refuses anything else', () => {
    const prod = {
      EXPO_PUBLIC_SUPABASE_URL: 'https://prodref123.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_abc',
      EXPO_PUBLIC_APP_ENV: 'production',
    };
    expect(releaseConfigProblems('production', prod)).toEqual([]);
    expect(
      releaseConfigProblems('production', {
        ...prod,
        EXPO_PUBLIC_SENTRY_DSN: 'https://abc123@o1.ingest.de.sentry.io/4508',
      }),
    ).toEqual([]);
    expect(
      releaseConfigProblems('production', {
        ...prod,
        EXPO_PUBLIC_SENTRY_DSN: 'sntrys_secret_token',
      }),
    ).toEqual([expect.stringContaining('EXPO_PUBLIC_SENTRY_DSN')]);
  });

  it('adds the Sentry build plugin only when the organization and project are named', () => {
    expect(sentryPlugin({})).toEqual([]);
    expect(sentryPlugin({ SENTRY_ORG: 'samarth' })).toEqual([]);
    expect(sentryPlugin({ SENTRY_ORG: 'samarth', SENTRY_PROJECT: 'android' })).toEqual([
      ['@sentry/react-native/expo', { organization: 'samarth', project: 'android' }],
    ]);
    expect(
      sentryPlugin({
        SENTRY_ORG: 'samarth',
        SENTRY_PROJECT: 'android',
        SENTRY_URL: 'https://de.sentry.io/',
      }),
    ).toEqual([
      [
        '@sentry/react-native/expo',
        { organization: 'samarth', project: 'android', url: 'https://de.sentry.io/' },
      ],
    ]);
  });

  it('never puts the Sentry auth token into the app config', () => {
    const plugins = JSON.stringify(
      sentryPlugin({ SENTRY_ORG: 'o', SENTRY_PROJECT: 'p', SENTRY_AUTH_TOKEN: 'sntrys_secret' }),
    );
    expect(plugins).not.toContain('sntrys_secret');
  });
});
