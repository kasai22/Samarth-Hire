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
   - **Authentication → Providers → Phone:** enable. For development, add the test numbers from
     `config.jsonc` (`919999900001`–`919999900003`, OTP `123456`) so no real SMS is sent.
   - **Authentication → Providers → Email:** confirm email ON; minimum password length 10, letters + digits.
   - **Authentication → MFA:** TOTP enabled (required for admin portal access).
   - **URL configuration:** site URL `http://localhost:3000`; redirect URLs `http://localhost:3000/**`,
     `http://admin.localhost:3000/**`, `samarth://**`.
   - **Database → Extensions:** `pg_cron` (the migration schedules job expiry when it is available).
5. Copy the project URL and anon key into `apps/portal/.env.local` and `apps/employee/.env.local`
   (names in `.env.example`). The **service-role key goes only into the portal's server env**
   (`SUPABASE_SERVICE_ROLE_KEY`) and is never exposed to the browser or the mobile app.

Creating an admin (development): create the user in the dashboard with an email, then set its
`app_metadata` (server-side only) to `{"role":"admin","admin_role":"super_admin"}`. User-editable
`user_metadata` can never grant admin; this is tested.

## Security model in one paragraph

RLS is enabled on every table and client roles start with no privileges. Grants are explicit and
column-level, so no client can write a status, payment, verification or moderation column. Lifecycle
changes (publishing, applying, status updates, payments, moderation) happen only in trusted server
functions, and database triggers enforce the state machines even for those. Employers have no access
to candidate tables: they see only the frozen application snapshot for their own company's applicants,
and CVs via short-lived signed URLs issued by the server. The candidate database package can never be
made purchasable (CHECK constraint plus order-line trigger). Audit, history, consent and ledger tables
are append-only.
