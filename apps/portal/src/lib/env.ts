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

/** Where this server runs. Not the same as NODE_ENV: `next start` is always NODE_ENV=production. */
export type DeploymentEnv = 'development' | 'test' | 'preview' | 'production';

/**
 * The deployment environment (D-106). Any production signal wins, so nothing can declare a
 * production deployment to be something else: SAMARTH_ENV=production, VERCEL_ENV=production, or a
 * production build (NODE_ENV=production) that does not declare test, preview or development.
 */
export function deploymentEnv(env: Record<string, string | undefined>): DeploymentEnv {
  const declared = env.SAMARTH_ENV?.trim().toLowerCase();
  const vercel = env.VERCEL_ENV?.trim().toLowerCase();
  if (declared === 'production' || vercel === 'production') return 'production';
  if (declared === 'preview' || vercel === 'preview') return 'preview';
  if (declared === 'test' || declared === 'development') return declared;
  return env.NODE_ENV === 'production' ? 'production' : env.NODE_ENV === 'test' ? 'test' : 'development';
}

/**
 * D-106: the fake payment provider never runs in production. Preview needs an explicit
 * ALLOW_FAKE_PAYMENTS_IN_PREVIEW=true. Returns the problem, or null when the configuration is allowed.
 * PAYMENT_PROVIDER defaults to fake, so an unset provider in production is refused too.
 */
export function fakePaymentsProblem(env: Record<string, string | undefined>): string | null {
  const provider = env.PAYMENT_PROVIDER?.trim() || 'fake';
  if (provider !== 'fake') return null;
  const where = deploymentEnv(env);
  if (where === 'production') {
    return 'PAYMENT_PROVIDER=fake (or unset) is not allowed in production. Configure razorpay_test only with approval; live payments are not available.';
  }
  if (where === 'preview' && env.ALLOW_FAKE_PAYMENTS_IN_PREVIEW !== 'true') {
    return 'PAYMENT_PROVIDER=fake in a preview deployment needs ALLOW_FAKE_PAYMENTS_IN_PREVIEW=true.';
  }
  return null;
}

/**
 * Production must serve the employer app and the admin console over https on two different hosts:
 * sessions are separated by host (D-53), and if both origins named the same host every request
 * would be treated as the admin console. Returns the problem, or null when the origins are allowed.
 */
export function originsProblem(where: DeploymentEnv, appOrigin: string, adminOrigin: string): string | null {
  if (where !== 'production') return null;
  let app: URL;
  let admin: URL;
  try {
    app = new URL(appOrigin);
    admin = new URL(adminOrigin);
  } catch {
    return 'NEXT_PUBLIC_APP_ORIGIN and NEXT_PUBLIC_ADMIN_ORIGIN must be valid URLs.';
  }
  if (app.protocol !== 'https:' || admin.protocol !== 'https:') {
    return 'NEXT_PUBLIC_APP_ORIGIN and NEXT_PUBLIC_ADMIN_ORIGIN must use https in production.';
  }
  if (app.hostname === admin.hostname) {
    return 'NEXT_PUBLIC_APP_ORIGIN and NEXT_PUBLIC_ADMIN_ORIGIN must be different hosts (D-53).';
  }
  return null;
}

/**
 * Called once at server start (instrumentation.ts): refuse to boot with a forbidden configuration.
 * The origins are checked as built (public values are inlined at build time), not as set at runtime.
 */
export function assertStartupEnv(env: Record<string, string | undefined>, pub: PublicEnv = readPublicEnv()): void {
  const problem =
    fakePaymentsProblem(env) ??
    originsProblem(deploymentEnv(env), pub.NEXT_PUBLIC_APP_ORIGIN, pub.NEXT_PUBLIC_ADMIN_ORIGIN);
  if (problem) throw new Error(`Refusing to start: ${problem}`);
}

export const serverSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    SAMARTH_ENV: z.enum(['development', 'test', 'preview', 'production']).optional(),
    VERCEL_ENV: z.string().optional(),
    ALLOW_FAKE_PAYMENTS_IN_PREVIEW: z.enum(['true', 'false']).optional(),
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
    PAYMENT_PROVIDER: z
      .enum(['fake', 'razorpay_test'], {
        message:
          "PAYMENT_PROVIDER must be 'fake' or 'razorpay_test'. Live Razorpay is not part of this build: it needs the owner's written approval and a reviewed code change (Docs/release/INTEGRATIONS.md)",
      })
      .default('fake'),
    RAZORPAY_KEY_ID: z
      .string()
      .regex(/^rzp_test_/, 'Only Razorpay TEST keys (rzp_test_…) are allowed')
      .optional(),
    RAZORPAY_KEY_SECRET: optionalSecret,
    RAZORPAY_WEBHOOK_SECRET: optionalSecret,
    // Email: console logs only; resend sends through the Resend HTTP API (Docs/release/INTEGRATIONS.md).
    EMAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
    RESEND_API_KEY: optionalSecret,
    EMAIL_FROM: z
      .string()
      .regex(/^[^<>@\s][^<>]*<[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+>$|^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/, 'EMAIL_FROM must be an address or "Name <address>"')
      .optional(),
    EMAIL_REPLY_TO: z.string().email().optional(),
    // SMS (India, DLT): console logs only; msg91 sends DLT-registered templates through MSG91.
    // OTP SMS reaches it only through the Supabase Send SMS hook (/api/v1/auth/send-sms).
    SMS_PROVIDER: z.enum(['console', 'msg91']).default('console'),
    MSG91_AUTH_KEY: optionalSecret,
    // MSG91 authkey for the OTP widget's server-side token check (candidate sign-in, D-119). The
    // same account authkey as MSG91_AUTH_KEY, which is used when this one is unset.
    MSG91_AUTHKEY: optionalSecret,
    MSG91_OTP_TEMPLATE_ID: z.string().regex(/^[A-Za-z0-9]{8,40}$/, 'MSG91_OTP_TEMPLATE_ID looks wrong').optional(),
    SMS_SENDER_ID: z.string().regex(/^[A-Z]{6}$/, 'SMS_SENDER_ID must be the 6-letter DLT header').optional(),
    SMS_DLT_ENTITY_ID: z.string().regex(/^\d{10,25}$/, 'SMS_DLT_ENTITY_ID must be the numeric DLT principal entity id').optional(),
    SMS_DLT_OTP_TEMPLATE_ID: z.string().regex(/^\d{10,25}$/, 'SMS_DLT_OTP_TEMPLATE_ID must be the numeric DLT template id').optional(),
    // Standard Webhooks secret Supabase shows for the HTTP Send SMS hook ("v1,whsec_…").
    SEND_SMS_HOOK_SECRET: z.string().regex(/^v1,whsec_[A-Za-z0-9+/=]{24,}$/, 'SEND_SMS_HOOK_SECRET must be "v1,whsec_…"').optional(),
    // Push: 'expo' sends through the Expo Push API (FCM credentials live in the EAS project, C-8).
    PUSH_PROVIDER: z.enum(['console', 'expo']).default('console'),
    EXPO_ACCESS_TOKEN: optionalSecret,
    // Bearer secret for /api/v1/internal/run-jobs (the scheduler). Unset = the endpoint is off.
    CRON_SECRET: z.string().min(32, 'CRON_SECRET must be at least 32 characters').optional(),
    ANALYTICS_PROVIDER: z.enum(['console', 'none']).default('console'),
    // Errors: console logs only; sentry sends redacted events to a Sentry-compatible DSN.
    ERROR_REPORTER: z.enum(['console', 'sentry']).default('console'),
    SENTRY_DSN: z.string().url().regex(/^https:\/\/[0-9a-f]+@[^/]+\/\d+$/, 'SENTRY_DSN must be https://<key>@<host>/<project>').optional(),
    SENTRY_ENVIRONMENT: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    // Support contact shown in the portal when the admin setting `support.contact` is empty (D-44).
    SUPPORT_EMAIL: z.string().email('SUPPORT_EMAIL must be an email address').optional(),
    SUPPORT_PHONE: z
      .string()
      .regex(/^\+?[0-9 ()-]{6,20}$/, 'SUPPORT_PHONE must be a phone number')
      .optional(),
    SUPPORT_HOURS: z.string().max(120).optional(),
  })
  .superRefine((env, ctx) => {
    const fake = fakePaymentsProblem(env as unknown as Record<string, string | undefined>);
    if (fake) ctx.addIssue({ code: 'custom', path: ['PAYMENT_PROVIDER'], message: fake });
    const need = (when: boolean, provider: string, names: (keyof typeof env)[]) => {
      const missing = names.filter((n) => !env[n]);
      if (when && missing.length) {
        ctx.addIssue({ code: 'custom', path: [names[0] as string], message: `${provider} needs ${missing.join(', ')}` });
      }
    };
    need(env.EMAIL_PROVIDER === 'resend', 'EMAIL_PROVIDER=resend', ['RESEND_API_KEY', 'EMAIL_FROM']);
    need(env.SMS_PROVIDER === 'msg91', 'SMS_PROVIDER=msg91', [
      'MSG91_AUTH_KEY',
      'MSG91_OTP_TEMPLATE_ID',
      'SMS_SENDER_ID',
      'SMS_DLT_ENTITY_ID',
      'SMS_DLT_OTP_TEMPLATE_ID',
      'SEND_SMS_HOOK_SECRET',
    ]);
    need(env.ERROR_REPORTER === 'sentry', 'ERROR_REPORTER=sentry', ['SENTRY_DSN']);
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
