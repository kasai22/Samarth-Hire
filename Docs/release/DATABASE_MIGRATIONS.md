# Database migrations

Written for: engineers changing the schema or applying it to a hosted Supabase project.

## 1. Rules

1. The schema lives only in `supabase/migrations/*.sql`, applied in filename order. There are no
   changes made by hand in the dashboard.
2. **Never edit a migration that has been applied to a shared project.** Add a new one.
3. Every migration is tested from scratch by `pnpm test:db` (PGlite: all migrations plus the seed,
   then RLS, grants, state machines and TypeScript ↔ SQL parity).
4. Migrations run against the **development** project first, then production, never the other
   way round.
5. Production migrations are applied only by the owner or an engineer they name, during a release,
   from a clean checkout of the release commit. Never from a developer's working branch.
6. Always run a dry run, read its output, and confirm the project ref before applying.

## 2. Writing a migration

```sh
npx supabase migration new <short_name>     # creates supabase/migrations/<timestamp>_<short_name>.sql
```

- New tables: `enable row level security`; revoke from `public, anon, authenticated`; grant only
  what is needed. The RLS test fails if a table has RLS off.
- New functions: `security definer` only when needed, always with `set search_path = ''`, and an
  explicit `revoke execute … from public, anon, authenticated` before any grant. The allowlist test
  fails if a client role gains an unexpected function.
- Enum values cannot be removed once added. Add them in their own migration (Postgres cannot use a
  new enum value in the same transaction that adds it).
- Destructive changes (drop, rename, type change, `not null` on existing data) need a two-step
  plan: add and backfill first, then remove in a later release.
- Mirror any new enum, state transition or permission in `packages/shared` and extend
  `parity.test.ts`.

Then run `pnpm test:db`, and `pnpm check` before committing.

## 3. Applying to the development project

```sh
npx supabase link --project-ref sfxsorstymeppuheclem
npx supabase migration list              # local-only rows are what will be applied
npx supabase db push --linked --dry-run  # must list exactly the expected migrations
npx supabase db push --linked
npx supabase migration list              # local and remote now match
```

Then verify, as service role (SQL editor):

```sql
select public.scheduled_jobs_status();     -- pg_cron true, six samarth-* jobs
```

Run the smoke journeys that touch the change (`QA_REPORT.md` §4).

The Supabase CLI calls a project's main branch "production". That is Supabase's branch naming;
check the **project ref**, not that label.

**State on 2026-12-06:** five migrations (`20261205001200` to `20261206000400`) are waiting to be
applied to the development project (`QA_REPORT.md` §1).

## 4. Applying to production (at release)

Prerequisites:
- the production project exists, in the agreed region, with PITR on;
- the migrations have been on the development project and passed the smoke journeys;
- a backup or PITR restore point from just before the change is confirmed.

```sh
git checkout <release tag>
npx supabase link --project-ref <production ref>     # read the ref aloud / have a second person check
npx supabase migration list
npx supabase db push --linked --dry-run
npx supabase db push --linked                        # without --include-seed: never seed production
npx supabase link --project-ref sfxsorstymeppuheclem # relink to development straight after
```

Then load the reviewed production reference data (§5) on the first release only, and verify as in §3.

## 5. Production reference data (first release only, D-115)

`supabase/seed.sql` is development data. It contains `payments.fake_allowed = true`, which must
never reach production. Production needs its own reviewed script, `supabase/reference/production.sql`
(not written yet: it depends on D-36 localities and D-07 prices), containing:
- the confirmed Visakhapatnam localities and PIN codes;
- sectors, categories, skills, education, experience, report and moderation reasons;
- packages with the approved prices and GST settings;
- settings, with `payments.fake_allowed` absent or `false`, policy URLs empty until Legal approves
  them, and support contact empty until Operations provides it.

Operations and Finance review the script. It is run once in the production SQL editor and committed.

## 6. If a migration fails part-way

Earlier files in the same push stay applied. Run `npx supabase migration list` to see exactly which
files were recorded, and check whether the failed file left any objects behind before retrying
(write migrations so they fail early, before any irreversible statement).
1. Read the error, fix it **in a new migration** if the failed file has been applied anywhere else,
   or in the failed file if it has never been applied to any shared project.
2. Run `pnpm test:db`, then a dry run again, then the push.

To undo an applied migration, write a forward migration that reverses it. For data loss, use the
restore procedures in `BACKUP_AND_RESTORE.md`.
