// Environment validation (zod). Public values are referenced statically so Next can inline them;
// server values are validated lazily so `next build` and tests never need secrets.
import { z } from 'zod';

/** Role claim of a legacy JWT-format Supabase key, or null if it is not a JWT. */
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

/**
 * The browser-visible Supabase key must be the PUBLISHABLE key (sb_publishable_…) or the legacy
 * anon JWT. A secret/service-role key here would ship to every browser, so it is refused outright.
 */
export function isPublicSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_publishable_')) return true;
  return jwtRole(key) === 'anon';
}

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string()
    .refine(isPublicSupabaseKey, {
      message:
        'NEXT_PUBLIC_SUPABASE_ANON_KEY must be the Supabase publishable key (sb_publishable_…) or the anon JWT — never a secret/service-role key or a URL',
    })
    .optional(),
  NEXT_PUBLIC_APP_ORIGIN: z.url().default('http://localhost:3000'),
  NEXT_PUBLIC_ADMIN_ORIGIN: z.url().default('http://admin.localhost:3000'),
});

export type PublicEnv = z.infer<typeof publicSchema>;

export function readPublicEnv(): PublicEnv {
  return publicSchema.parse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    NEXT_PUBLIC_APP_ORIGIN: process.env.NEXT_PUBLIC_APP_ORIGIN || undefined,
    NEXT_PUBLIC_ADMIN_ORIGIN: process.env.NEXT_PUBLIC_ADMIN_ORIGIN || undefined,
  });
}

export function supabaseConfigured(env: PublicEnv = readPublicEnv()): boolean {
  return Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

const optionalSecret = z.string().min(1).optional();

export const serverSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    SUPABASE_SERVICE_ROLE_KEY: z
      .string()
      .refine(
        (k) => k.startsWith('sb_secret_') || (k.startsWith('eyJ') && !isPublicSupabaseKey(k)),
        {
          message:
            'SUPABASE_SERVICE_ROLE_KEY must be the Supabase secret key (sb_secret_…) or service_role JWT',
        },
      )
      .optional(),
    // Payments: only the fake provider and Razorpay TEST mode exist in this codebase.
    PAYMENT_PROVIDER: z.enum(['fake', 'razorpay_test']).default('fake'),
    RAZORPAY_KEY_ID: z
      .string()
      .regex(/^rzp_test_/, 'Only Razorpay TEST keys (rzp_test_…) are allowed')
      .optional(),
    RAZORPAY_KEY_SECRET: optionalSecret,
    RAZORPAY_WEBHOOK_SECRET: optionalSecret,
    EMAIL_PROVIDER: z.enum(['console']).default('console'),
    SMS_PROVIDER: z.enum(['console']).default('console'),
    // Push: 'expo' sends through the Expo Push API (FCM credentials live in the EAS project, C-8).
    PUSH_PROVIDER: z.enum(['console', 'expo']).default('console'),
    EXPO_ACCESS_TOKEN: optionalSecret,
    // Bearer secret for /api/v1/internal/run-jobs (the scheduler). Unset = the endpoint is off.
    CRON_SECRET: z.string().min(32, 'CRON_SECRET must be at least 32 characters').optional(),
    ANALYTICS_PROVIDER: z.enum(['console', 'none']).default('console'),
    ERROR_REPORTER: z.enum(['console']).default('console'),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  })
  .superRefine((env, ctx) => {
    if (
      env.PAYMENT_PROVIDER === 'razorpay_test' &&
      !(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message:
          'razorpay_test needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET',
      });
    }
  });

export type ServerEnv = z.infer<typeof serverSchema>;

const SECRET_NAME = /SERVICE_ROLE|SECRET|PRIVATE|PASSWORD/i;

/** Fails if any variable that would be inlined into browser bundles looks like a secret. */
export function assertNoPublicSecrets(env: Record<string, string | undefined>): void {
  const leaked = Object.keys(env).filter(
    (k) => k.startsWith('NEXT_PUBLIC_') && SECRET_NAME.test(k),
  );
  if (leaked.length > 0) {
    throw new Error(`Secrets must never use the NEXT_PUBLIC_ prefix: ${leaked.join(', ')}`);
  }
}

export function parseServerEnv(env: Record<string, string | undefined>): ServerEnv {
  assertNoPublicSecrets(env);
  const cleaned = Object.fromEntries(
    Object.entries(env).map(([k, v]) => [k, v === '' ? undefined : v]),
  );
  return serverSchema.parse(cleaned);
}
