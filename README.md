# Samarth Hire

**Frontline and Bulk Hiring.** A recruitment marketplace for blue-collar and entry-level jobs, launching in
Visakhapatnam, Andhra Pradesh.

| Surface  | Who                | Technology                                | Code            |
| -------- | ------------------ | ----------------------------------------- | --------------- |
| Employee | Job seekers        | Android app — React Native, Expo SDK 58   | `apps/employee` |
| Employer | Hiring companies   | Web — Next.js 16 (app host)               | `apps/portal`   |
| Admin    | Samarth operations | Web — same Next.js app on the admin host  | `apps/portal`   |
| Backend  | All three          | Supabase: PostgreSQL + RLS, Auth, Storage | `supabase/`     |

There are three user experiences, two front-end codebases and one backend. Admin is **web-only** with one Admin
role and mandatory authenticator-app MFA (D-107, D-109).

## Repository layout

```
apps/
  employee/        Expo Router app (Android only)
  portal/          Next.js: employer routes (app host) + admin console (admin host), API routes
packages/
  shared/          Domain enums, state machines, pricing/GST, zod schemas, permission matrices
  design-tokens/   Generated tokens + icons from the Samarth Design System (do not edit generated files)
  i18n/            English + Telugu message catalogs (Telugu is machine-drafted, pending native review)
  db-tests/        Database tests: every migration run in PGlite (RLS, RPCs, triggers)
supabase/
  migrations/      Schema, RLS, functions — applied in filename order, never edited once shared
  seed.sql         Reference data (Vizag localities, taxonomy, packages, settings)
  seed.dev-jobs.sql  Synthetic companies and jobs for development only (never production)
scripts/           Design-system sync, i18n parity, auth config and secret checks, admin bootstrap
Design System/     Source of truth for tokens, components, logos (owned by Design)
Docs/              Requirements, architecture, decisions, traceability, release and runbooks
```

## Prerequisites

- Node **24** (`>=22` works) and **pnpm 12.25.1** (`corepack enable`).
- For the employee app: an Expo account and EAS CLI (`npx eas-cli@latest`); no Android Studio needed.
- A Supabase **development** project (hosted; this repo is linked to the dev project ref only).

## First-time setup

```bash
pnpm install
cp apps/portal/.env.example apps/portal/.env.local       # fill in DEVELOPMENT values only
cp apps/employee/.env.example apps/employee/.env.local
pnpm check                                               # everything CI runs, locally
```

Environment templates list names only. Never commit `.env*` files (ignored) and never put the service-role key in
`apps/employee` or any `NEXT_PUBLIC_`/`EXPO_PUBLIC_` variable — `pnpm secrets:check` and lint refuse it. See
[Docs/release/ENVIRONMENT_SETUP.md](Docs/release/ENVIRONMENT_SETUP.md) for every variable.

## Everyday commands

| Command                    | What it does                                                                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev:portal`          | Employer app on `http://localhost:3000`, admin on `http://admin.localhost:3000`                                    |
| `pnpm dev:employee`        | Expo dev server for the development build                                                                          |
| `pnpm check`               | Design tokens, i18n parity, auth config, secrets, typecheck, lint, all tests                                       |
| `pnpm test:db`             | Database tests only (PGlite, no Docker or network)                                                                 |
| `pnpm build:portal`        | Production build of the portal                                                                                     |
| `pnpm e2e:portal`          | Build, then Playwright smoke tests against `next start`                                                            |
| `pnpm ds:sync`             | Regenerate design tokens from `Design System/`                                                                     |
| `pnpm i18n:check --strict` | Go-live gate: fails until every user-facing Telugu string has a recorded native review (`pnpm i18n:review status`) |

## Database

Migrations live in `supabase/migrations` and are verified in PGlite by `pnpm test:db` on every change. Applying
them to the hosted **development** project is a reviewed, manual step (`supabase db push --dry-run` first). Never
point the CLI at production from a developer machine. Full procedure:
[Docs/release/DATABASE_MIGRATIONS.md](Docs/release/DATABASE_MIGRATIONS.md).

## Architecture and decisions

- [Docs/architecture/ARCHITECTURE.md](Docs/architecture/ARCHITECTURE.md) — system design, security model, data flows
- [Docs/Requirements/DECISIONS_AND_ASSUMPTIONS.md](Docs/Requirements/DECISIONS_AND_ASSUMPTIONS.md) — every product and engineering decision (D-xx)
- [Docs/Requirements/REQUIREMENTS_TRACEABILITY.md](Docs/Requirements/REQUIREMENTS_TRACEABILITY.md) — PRD requirement → code → test evidence
- [Docs/release/](Docs/release/) — release documents:
  - [RELEASE_READINESS_REPORT.md](Docs/release/RELEASE_READINESS_REPORT.md): start here.
  - [HUMAN_ACTIONS_REQUIRED.md](Docs/release/HUMAN_ACTIONS_REQUIRED.md)
  - [DEPLOYMENT.md](Docs/release/DEPLOYMENT.md), [ROLLBACK.md](Docs/release/ROLLBACK.md) and
    [INCIDENT_RESPONSE.md](Docs/release/INCIDENT_RESPONSE.md)
  - [RELEASE_CHECKLIST.md](Docs/release/RELEASE_CHECKLIST.md) and
    [ANDROID_RELEASE.md](Docs/release/ANDROID_RELEASE.md)
  - security, QA, backup, integrations, business and legal inputs.
- [Docs/runbooks/](Docs/runbooks/) — day-to-day operations:
  - [employer onboarding](Docs/runbooks/EMPLOYER_ONBOARDING.md)
  - [admin operations](Docs/runbooks/ADMIN_OPERATIONS.md)
  - [payment exceptions](Docs/runbooks/PAYMENT_EXCEPTIONS.md)
  - [moderation](Docs/runbooks/MODERATION.md)
  - [data requests](Docs/runbooks/DATA_REQUESTS.md)

Security in one paragraph: every table has row-level security with default deny; clients write only through
`SECURITY DEFINER` functions that check role, company permission or admin permission (aal2) and write an
append-only audit record; the service-role key is used only by the payment webhook, the scheduled-job runner and
operator scripts; money is marked paid only by a signature-verified webhook.

## Contributing

- Branch from `main`; one logical change per commit (`feat(scope): …`, `fix(scope): …`, `docs: …`).
- CI (`.github/workflows/ci.yml`) must be green before merging.
- Add a new migration rather than editing one that has been applied to a shared project.
- New user-facing text goes into both `en.json` and `te.json` (Telugu `null` = pending translation).
