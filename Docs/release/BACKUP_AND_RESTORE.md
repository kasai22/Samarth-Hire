# Backup and restore runbook

Written for: the engineer on call for Samarth, and the product owner who approves the hosting plan
(D-25).

Date: 2026-12-06. **State:** this runbook is written and the local schema rebuild drill passes
(§6). **No restore drill has been run on a hosted project yet.** That drill is a launch blocker
(PRD §15, D-25) and is listed in `HUMAN_ACTIONS_REQUIRED.md`.

## 1. What has to be recoverable

| What | Where it lives | Covered by Supabase database backups? | How it is protected |
|---|---|---|---|
| All database data: accounts (`auth` schema), profiles, jobs, applications, orders, payments, refunds, credits, rewards, audit log, settings, pg_cron jobs | Supabase Postgres | **Yes** | Daily backups; point-in-time recovery (PITR) once enabled (§2) |
| Schema and functions | `supabase/migrations/` in Git | Yes, and in Git | Rebuildable from Git at any time (§6) |
| Candidate CVs | Storage bucket `candidate-files` (private) | **No.** Database backups contain the object *records*, not the files. | Separate copy (§3) |
| Company logos | Storage bucket `company-logos` (public) | **No** | Separate copy (§3), or ask employers to re-upload |
| Reference data (localities, taxonomies, packages, settings) | Database | Yes | Also in the reviewed production reference-data script (D-115) |
| Hosting environment variables and secrets | Hosting platform, Supabase dashboard, EAS | No | Owner's password manager. Never in Git or chat. |
| Supabase dashboard settings (auth providers, SMTP, hooks, rate limits, URL allowlist) | Supabase project | No | `SECURITY_REVIEW.md` §3 and `INTEGRATIONS.md` list every setting; re-enter from those |
| Android upload key | EAS (managed credentials) and Google Play App Signing | n/a | Play App Signing holds the app-signing key. If the upload key is lost, Google can reset it. Keep EAS account access in two people's hands. |

## 2. Database backups: what to switch on

**Decision needed (D-25, owner: product owner, as it costs money):**

| Option | What you get | Recovery point (data you could lose) |
|---|---|---|
| Supabase **Pro** plan, daily backups | One backup a day, kept 7 days, restorable from the dashboard | Up to 24 hours |
| Pro plan **+ PITR add-on** (recommended for production) | Restore to any second within the retention window | About 2 minutes |

Payments and consent records are written continuously, so losing a day of them is costly to
reconstruct. **Recommendation: PITR on production from launch day; daily backups are enough for
development.** Check the current Supabase plan terms and prices before approving; they change.

**Proposed targets (for the owner to accept):** recovery point 5 minutes with PITR; recovery time
4 hours from decision to service restored.

## 3. Storage backups (CVs and logos)

Database backups do not contain Storage files, so they need their own copy.

- **Proposed:**
  - a nightly copy of both buckets to a private, encrypted bucket in an India region (for example
    AWS S3 `ap-south-1`), using Supabase Storage's S3-compatible endpoint and a sync tool such as
    `rclone`;
  - copies kept 30 days;
  - read access only for the on-call engineer.
- **Why it matters:** CVs are personal data. The copy is subject to the same retention rules
  (`RETENTION_MATRIX.md`): a CV deleted in Samarth must disappear from the copy within its
  retention window. The privacy notice must mention it.
- **Not built:** this needs an account, credentials and a scheduler that do not exist yet. It is
  listed in `HUMAN_ACTIONS_REQUIRED.md`. Until it exists, a lost CV can only be re-uploaded by the
  candidate. Where the file record survives but the file does not, employers see "This CV is not
  available right now" rather than an error page.

## 4. Restore procedures

Always restore into a **new** project first when you can, check it, then switch over. Restoring
over the live project destroys everything written after the restore point.

### A. Restore to a new project (preferred)

1. Supabase Dashboard → the affected project → Database → Backups.
2. Choose the backup or point in time just **before** the incident. Write the exact time down.
3. Choose "Restore to a new project". This needs PITR or a paid plan; if it is unavailable, use C.
4. In the new project, re-enter the dashboard settings (auth providers, SMTP, Send SMS hook, rate
   limits, MFA, URL allowlist). Use `SECURITY_REVIEW.md` §3 and `INTEGRATIONS.md` as the checklist.
5. Copy Storage files back from the storage copy (§3).
6. Verify (§5).
7. Switch the hosting environment's `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and
   `SUPABASE_SERVICE_ROLE_KEY` to the new project and redeploy. The Android app needs a new build if
   its Supabase URL changes, so prefer B when the app is already in users' hands.

### B. Restore in place

1. Put the portal into maintenance: pause the scheduler (§5, step 6) and announce the outage.
2. Supabase Dashboard → Database → Backups → Restore (daily) or Point in time.
3. The project is unavailable while it restores. The project URL and keys stay the same, so
   neither the portal nor the app needs a change.
4. Verify (§5), then resume the scheduler.

### C. Logical dump and reload

Use this for moving between projects, or when the dashboard restore is unavailable. It needs the
Supabase CLI and Docker on the machine doing it.

```sh
# From the source project (read-only; asks for the database password)
npx supabase db dump --remote --role-only -f roles.sql
npx supabase db dump --remote -f schema.sql
npx supabase db dump --remote --data-only --use-copy -f data.sql
# Into the target project, in this order: roles.sql, schema.sql, data.sql
```

The dump contains personal data. Keep it on an encrypted disk, never in the repository or chat,
and delete it when the restore is verified.

## 5. After any restore: verification checklist

Record each result in the incident notes.

1. `npx supabase migration list` shows the same migrations locally and on the restored project.
2. `select public.scheduled_jobs_status();` (as service role) shows `pg_cron: true` and the six jobs
   `samarth-credit-policies`, `samarth-expire-jobs`, `samarth-expire-orders`,
   `samarth-flag-delayed-webhooks`, `samarth-job-alerts` and `samarth-unlock-rewards`.
3. Row counts of `companies`, `jobs`, `applications`, `orders`, `payment_transactions`, `refunds` and
   `candidate_profiles` are plausible against the last known figures (Admin dashboard).
4. `GET /api/health` answers 200 and the run-jobs endpoint answers 200 with every task `ok` or
   `not_configured`.
5. The smoke journeys in `QA_REPORT.md` §4: employer sign-in, Admin sign-in with MFA, candidate OTP
   sign-in, job search, and a test-mode checkout.
6. **Close the gap between the restore point and now:**
   - **Payments:** list Razorpay payments and refunds from the restore point onwards (Razorpay
     Dashboard). The `payments` and `refunds` reconciliation tasks pick up orders still marked
     delayed; any payment the restored database has never heard of must be matched to its order by
     hand, or refunded.
   - **Deletion requests:** any account or data deletion completed after the restore point has been
     undone by the restore. Re-apply it from the Admin data-request queue and the audit trail before
     reopening. This is a legal obligation (DPDP Act).
   - **Consents and withdrawals** given after the restore point are lost: tell affected users if
     they can be identified.
7. Resume the scheduler and watch the error reporter for an hour.

## 6. Drill record

| Date | Drill | Result |
|---|---|---|
| 2026-12-06 | **Local schema rebuild:** all 35 migrations applied in order to an empty database, then the seed, then the Row Level Security suite (`pnpm --filter @samarth/db-tests exec vitest run test/migrations.test.ts test/rls.test.ts`) | Pass: 33 tests in 4.8 s. This proves the schema, functions, policies and grants can be rebuilt from Git alone. |
| Not yet run | **Hosted restore drill** on the development project: take a backup or dump, restore into a scratch project (A or C), run §5, record the time taken, delete the scratch project | Blocks launch. Needs a plan that supports it, plus Docker for C. |
| Not yet run | **Storage restore:** restore one CV from the storage copy and download it as the candidate | Blocks launch once §3 exists |

Repeat the hosted drill every six months and after any change of plan or region.
