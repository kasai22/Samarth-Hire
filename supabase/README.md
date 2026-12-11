# Supabase: schema, security and seed data

Everything about the database lives in version control:

| Path                   | What it is                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.jsonc`         | Auth, storage, hooks and SMS/OTP settings for `supabase start` (local) and as the reference for the hosted project.                         |
| `migrations/*.sql`     | The schema, applied in filename order. **Never edit a migration after it has been applied to a shared project**; add a new one.             |
| `seed.sql`             | Synthetic reference data only (Visakhapatnam localities, sectors, categories, vocabularies, packages, settings). **No personal data.**      |
| `../packages/db-tests` | Tests that apply every migration plus the seed to an in-memory Postgres (PGlite) and check RLS, grants, state machines and TS ↔ SQL parity. |

## Testing (no Docker, no credentials)

```sh
pnpm test:db
```

This boots PGlite, loads `packages/db-tests/shim/supabase-shim.sql` (a test-only stand-in for
Supabase's `auth` and `storage` schemas and API roles), then every migration and `seed.sql`.
Tests impersonate users the same way the Supabase API does: `SET LOCAL ROLE authenticated` and
`request.jwt.claims`.

Limits of the shim: it does not run GoTrue, Storage or PostgREST, and pg_cron is skipped. Migrations
must still be verified once against the hosted development project (see below).

## Hosted development project (decision: Phase 1 uses a hosted dev project, not local Docker)

You do these steps yourself. Keys go in your shell or `.env.local` files, **never in chat or commits**.

1. Create a Supabase project **for development only** (region: Mumbai `ap-south-1`). Never point
   this repo at a production project during the MVP build.
2. Log in and link:
   ```sh
   pnpm exec supabase login                       # opens the browser; stores a personal token locally
   pnpm exec supabase link --project-ref <dev-project-ref>
   ```
3. Review what will change, then push migrations and the synthetic seed:
   ```sh
   pnpm exec supabase db push --dry-run
   pnpm exec supabase db push --include-seed
   ```
4. In the dashboard, set what `config.jsonc` declares locally:
   - **Authentication → Hooks:** Custom Access Token → `public.custom_access_token_hook`.
   - **Authentication → Providers → Phone:** applied by `supabase config push` (see "Phone (OTP)
     authentication" below).
   - **Authentication → Providers → Email:** confirm email ON; minimum password length 10, letters + digits.
   - **Authentication → MFA:** TOTP enabled (required for admin portal access).
   - **URL configuration:** site URL `http://localhost:3000`; redirect URLs `http://localhost:3000/**`,
     `http://admin.localhost:3000/**`, `samarth://**`.
   - **Authentication → Email templates** (employer and admin portal links land on `/auth/confirm`,
     which verifies the token on the server and sets the session cookie for that host):
     - Confirm signup: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/onboarding`
     - Reset password: `{{ .RedirectTo }}` is already `<origin>/auth/confirm?next=/reset-password`;
       use `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=recovery` so admin resets stay on the
       admin host.
     - Invite user (admin invitations): `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=invite`.
     The default `{{ .ConfirmationURL }}` templates also work (PKCE `code` flow) when the link is
     opened in the same browser that requested it.
   - **Database → Extensions:** `pg_cron` (the migration schedules job expiry when it is available).
5. Copy the project URL and anon key into `apps/portal/.env.local` and `apps/employee/.env.local`
   (names in `.env.example`). The **service-role key goes only into the portal's server env**
   (`SUPABASE_SERVICE_ROLE_KEY`) and is never exposed to the browser or the mobile app.

Creating an admin (development): create the user in the dashboard with an email, then set its
`app_metadata` (server-side only) to `{"role":"admin","admin_role":"super_admin"}`. User-editable
`user_metadata` can never grant admin; this is tested.

## Phone (OTP) authentication

Candidates sign in with a phone number and a one-time code. The apps only ever call
`supabase.auth.signInWithOtp({ phone })` and `supabase.auth.verifyOtp({ phone, token, type: 'sms' })`.
Generating, sending and checking codes is Supabase Auth's job, and there is **no OTP bypass in app
code**. Switching SMS providers (for example to Twilio Verify) is therefore a configuration change only.

### Development (now): test numbers, no paid SMS

| Test number (enter as) | Fixed OTP |
| ---------------------- | --------- |
| `+91 99999 00001`      | `123456`  |
| `+91 99999 00002`      | `123456`  |
| `+91 99999 00003`      | `123456`  |

- No SMS provider is enabled, so **only these numbers can sign in**. Supabase answers them from the
  test map without sending anything.
- Supabase will not enable phone sign-in without something to send SMS. In development that is the
  **Send SMS hook `public.sms_disabled_hook`** (migration `20261203001200`), which **refuses every
  send**: any non-test number gets the error "SMS sending is disabled in this environment". No SMS
  account or subscription is needed. The one exception is MSG91 widget sign-in (D-119, migration
  `20261211000100`): for a number the portal has armed after checking MSG91's token, the hook keeps
  the OTP for the app to claim instead of refusing, so the widget can be tested here too.
- The numbers are fictional (`9199999000xx`). `pnpm auth:check` refuses any test OTP outside that
  range, so a real person's phone can never get a fixed code.
- **Hosted dev project:** `pnpm exec supabase config push` applies the hooks, test numbers and the
  other auth settings from `config.jsonc`. Then, in the dashboard under **Authentication → Sign In /
  Providers → Phone**, check that **Test OTPs Valid Until** is set (at most 6 months ahead) and
  renew it when it lapses.
- Production must switch this hook off and enable a real provider: `pnpm auth:check` fails otherwise,
  and also rejects all-zero or `placeholder` provider values in any `prod` remote.

### Production: real provider, no fixed OTPs

Production runs in a **separate** Supabase project. Add it to `config.jsonc` as a remote whose name
contains `prod`. `pnpm auth:check` (part of `pnpm check` and CI) then requires:

```jsonc
"remotes": {
  "production": {
    "project_id": "<prod-project-ref>",
    "auth": {
      "sms": {
        "enabled": true,
        "test_otp": {},                  // mandatory: remotes inherit the base test numbers otherwise
        "twilio_verify": {
          "enabled": true,
          "account_sid": "AC…",           // identifier, not secret
          "message_service_sid": "VA…",   // Verify Service SID
          "auth_token": "env(SUPABASE_AUTH_SMS_TWILIO_VERIFY_AUTH_TOKEN)"  // secret: env only
        }
      }
    }
  }
}
```

The production remote must also set `"hook": { "send_sms": { "enabled": false } }` under `auth`.

**Or, for an Indian DLT provider (built: MSG91, `Docs/release/INTEGRATIONS.md` §2):** no built-in
provider, and the Send SMS hook points at the portal instead:

```jsonc
"auth": {
  "sms": { "enabled": true, "test_otp": {} },
  "hook": {
    "send_sms": {
      "enabled": true,
      "uri": "https://<app host>/api/v1/auth/send-sms",
      "secrets": "env(SUPABASE_AUTH_HOOK_SEND_SMS_SECRETS)"   // same value as the portal's SEND_SMS_HOOK_SECRET
    }
  }
}
```

`pnpm auth:check` accepts exactly one sender: one provider **or** an https hook, never both.
The check fails if production has any test OTP, keeps the dev refuse-all SMS hook, has no SMS provider (or more than one), or if
any provider secret is written literally instead of through `env(...)`. Before launch, also confirm
DLT sender/template registration for Indian SMS with the chosen provider (D-22).

## Security model in one paragraph

RLS is enabled on every table and client roles start with no privileges. Grants are explicit and
column-level, so no client can write a status, payment, verification or moderation column. Lifecycle
changes (publishing, applying, status updates, payments, moderation) happen only in trusted server
functions, and database triggers enforce the state machines even for those. Employers have no access
to candidate tables: they see only the frozen application snapshot for their own company's applicants,
and CVs via short-lived signed URLs issued by the server. The candidate database package can never be
made purchasable (CHECK constraint plus order-line trigger). Audit, history, consent and ledger tables
are append-only.
