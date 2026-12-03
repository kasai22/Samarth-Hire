// Environment validation (zod). Public values are referenced statically so Next can inline them;
// server values are validated lazily so `next build` and tests never need secrets.
import { z } from 'zod';

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20).optional(),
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
    SUPABASE_SERVICE_ROLE_KEY: optionalSecret,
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
    PUSH_PROVIDER: z.enum(['console']).default('console'),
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
