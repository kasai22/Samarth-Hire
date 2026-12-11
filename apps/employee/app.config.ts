// Dynamic layer over app.json: one variant per EAS build profile, so development, preview and
// production builds can be installed side by side on the same phone.
// APP_VARIANT is set per profile in eas.json; local `expo start` defaults to development.
import type { ConfigContext, ExpoConfig } from 'expo/config';

type Variant = 'development' | 'preview' | 'production';

const VARIANTS: Record<Variant, { nameSuffix: string; packageSuffix: string; scheme: string }> = {
  development: { nameSuffix: ' (Dev)', packageSuffix: '.dev', scheme: 'samarth-dev' },
  preview: { nameSuffix: ' (Preview)', packageSuffix: '.preview', scheme: 'samarth-preview' },
  production: { nameSuffix: '', packageSuffix: '', scheme: 'samarth' },
};

function variantFrom(value: string | undefined): Variant {
  return value === 'preview' || value === 'production' ? value : 'development';
}

/**
 * Supabase projects that must never back a production build: the hosted development project
 * (ENVIRONMENT_SETUP.md, HUMAN_ACTIONS_REQUIRED.md H-02).
 */
export const NON_PRODUCTION_SUPABASE_REFS: readonly string[] = ['sfxsorstymeppuheclem'];

/**
 * Same rule as isPublicSupabaseKey in src/lib/env.ts (a test keeps them in step). Repeated here
 * because Expo loads this file with Node and transpiles only this file, not what it imports.
 */
export function isPublishableKey(key: string): boolean {
  if (key.startsWith('sb_publishable_')) return true;
  const payload = key.split('.')[1];
  if (!key.startsWith('eyJ') || !payload) return false;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as {
      role?: unknown;
    };
    return json.role === 'anon';
  } catch {
    return false;
  }
}

/**
 * What is wrong with a preview or production build's public configuration; empty when it may be
 * built. At run time a wrong configuration only shows a "not configured" notice (src/lib/env.ts),
 * so without this check a broken build would still upload. Never includes a key's value.
 */
export function releaseConfigProblems(
  variant: Variant,
  env: Record<string, string | undefined>,
): string[] {
  if (variant === 'development') return [];
  const problems: string[] = [];
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !key) {
    problems.push('EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must both be set.');
  } else {
    const ref = /^https:\/\/([a-z0-9-]+)\.supabase\.co\/?$/.exec(url)?.[1];
    if (!ref) {
      problems.push(
        `EXPO_PUBLIC_SUPABASE_URL must be https://<project-ref>.supabase.co for a ${variant} build.`,
      );
    } else if (variant === 'production' && NON_PRODUCTION_SUPABASE_REFS.includes(ref)) {
      problems.push(
        `EXPO_PUBLIC_SUPABASE_URL is the development project (${ref}); production needs the production project.`,
      );
    }
    if (!isPublishableKey(key)) {
      problems.push(
        'EXPO_PUBLIC_SUPABASE_ANON_KEY is not a publishable key. A secret key must never be bundled.',
      );
    }
  }

  const dsn = env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (dsn && !/^https:\/\/[0-9a-f]+@[a-z0-9.-]+(:\d+)?\/\d+$/i.test(dsn)) {
    problems.push(
      'EXPO_PUBLIC_SENTRY_DSN must be a Sentry DSN (https://<key>@<host>/<project-id>), or unset.',
    );
  }

  // MSG91 widget sign-in (D-119): all three or none. Half a configuration would silently fall back
  // to Supabase SMS codes in a build that was meant to use MSG91.
  const msg91 = [
    'EXPO_PUBLIC_MSG91_WIDGET_ID',
    'EXPO_PUBLIC_MSG91_TOKEN_AUTH',
    'EXPO_PUBLIC_API_URL',
  ].filter((name) => env[name]?.trim());
  if (msg91.length > 0 && msg91.length < 3) {
    problems.push(
      'EXPO_PUBLIC_MSG91_WIDGET_ID, EXPO_PUBLIC_MSG91_TOKEN_AUTH and EXPO_PUBLIC_API_URL must be set together, or all left unset.',
    );
  } else if (msg91.length === 3) {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(env.EXPO_PUBLIC_API_URL!.trim())) {
      problems.push(`EXPO_PUBLIC_API_URL must be the portal's https:// origin for a ${variant} build.`);
    }
    for (const name of ['EXPO_PUBLIC_MSG91_WIDGET_ID', 'EXPO_PUBLIC_MSG91_TOKEN_AUTH']) {
      if (!/^[A-Za-z0-9]{8,64}$/.test(env[name]!.trim())) {
        problems.push(`${name} does not look like an MSG91 widget value (MSG91 › OTP › Widgets / Tokens).`);
      }
    }
  }

  if (env.EXPO_PUBLIC_APP_ENV !== variant) {
    problems.push(
      `EXPO_PUBLIC_APP_ENV is "${env.EXPO_PUBLIC_APP_ENV ?? ''}" but this is a ${variant} build; set it to "${variant}".`,
    );
  }
  return problems;
}

/**
 * The Sentry build plugin uploads source maps and native symbols so crash reports show real file
 * names and lines. It is added only when the EAS environment names the Sentry organization and
 * project; the upload also needs SENTRY_AUTH_TOKEN as an EAS secret. Without them builds are
 * unchanged and reports still arrive, just without readable stack traces.
 */
export function sentryPlugin(
  env: Record<string, string | undefined>,
): NonNullable<ExpoConfig['plugins']> {
  const organization = env.SENTRY_ORG?.trim();
  const project = env.SENTRY_PROJECT?.trim();
  if (!organization || !project) return [];
  const url = env.SENTRY_URL?.trim();
  return [['@sentry/react-native/expo', { organization, project, ...(url ? { url } : {}) }]];
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = variantFrom(process.env.APP_VARIANT);
  const v = VARIANTS[variant];
  // On EAS build machines a preview or production build with a missing or wrong public
  // configuration fails here, before anything is built. Local eas commands, which also read this
  // file, are not blocked.
  if (process.env.EAS_BUILD) {
    const problems = releaseConfigProblems(variant, process.env);
    if (problems.length) {
      throw new Error(
        `The EAS environment variables for this ${variant} build are not valid:\n- ${problems.join('\n- ')}`,
      );
    }
  }
  return {
    ...config,
    name: `${config.name ?? 'Samarth Hire'}${v.nameSuffix}`,
    slug: config.slug ?? 'employee',
    scheme: v.scheme,
    android: {
      ...config.android,
      package: `${config.android?.package}${v.packageSuffix}`,
      // FCM for push (C-8): an EAS file environment variable holding google-services.json.
      ...(process.env.GOOGLE_SERVICES_JSON
        ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
        : {}),
    },
    plugins: [
      // expo-dev-client adds an "exp+employee" deep-link scheme for opening development servers.
      // Preview and production builds have no dev client, so they do not register that scheme.
      ...((variant === 'development'
        ? config.plugins
        : config.plugins?.map((plugin) =>
            plugin === 'expo-dev-client'
              ? (['expo-dev-client', { addGeneratedScheme: false }] as [string, unknown])
              : plugin,
          )) ?? []),
      ...sentryPlugin(process.env),
    ],
    extra: { ...config.extra, appVariant: variant },
  };
};
