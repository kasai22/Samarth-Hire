# Production rollback guide

Written for: the engineer on call when a release goes wrong.

**Rule of thumb:** roll the **application** back first; it takes seconds and loses nothing. Roll
the **database** back only for data corruption, and only with the owner's agreement, because a
database restore loses everything written since the restore point.

## 1. Decide (within 5 minutes of noticing)

| Symptom after a release | Action |
|---|---|
| Errors, broken pages, failing sign-in or checkout, with no bad data written | **§2: roll back the app** |
| A migration failed part-way | §3 (the app version still running usually keeps working; do not roll the app back past the schema it needs) |
| Wrong data is being written (prices, statuses, payments) | §2 immediately to stop it, then §4 to repair the data |
| Data loss or corruption across many records | §2, then the owner decides on §5 |
| Problem in the Android app | §6 |

## 2. Roll back the portal

**Vercel:** Project → Deployments → the last good production deployment → "Instant Rollback" (or
Promote). Both hosts switch together, since they are one deployment.

**Other hosts:** redeploy the previous release tag.

Then:
1. Check both `/api/health` URLs and sign in as an employer and as the Admin.
2. Instant rollback restores the old build, which carries its own inlined public variables. If the
   bad release changed **server** variables, set them back too.
3. Vercel crons follow the production deployment; check run-jobs answers 200.

Rolling back the app is always safe **if** migrations followed the expand-then-contract rule
(`DATABASE_MIGRATIONS.md` §2). This is why a release never removes a column in the same release
that stops using it.

## 3. A migration failed

1. Do not retry blindly. `npx supabase migration list` shows what was applied.
2. If the running app works, leave it. Fix forward with a new migration, tested with
   `pnpm test:db` and on the development project first.
3. If the running app is broken by a partly applied migration, roll the app back (§2) to the version
   matching the schema, then fix forward.

## 4. Repair wrong data without a restore

- Admin-correctable records (job status, company status, orders, refunds) are corrected through the
  admin console, so the correction is audited. `PAYMENT_EXCEPTIONS.md` covers money.
- Anything else: a reviewed SQL script, run once in the production SQL editor by the engineer with
  the owner watching. It must write an `audit.audit_log` entry explaining the correction. Keep the
  script in the incident notes.

## 5. Restore the database (last resort)

Follow `BACKUP_AND_RESTORE.md` §4, preferring "restore to a new project". Everything after the
restore point must be reconciled: payments with Razorpay, deletion requests re-applied (legal
obligation), and users told if their actions were lost. The owner decides; record the decision.

## 6. Android app

An installed app cannot be rolled back.
1. If the release is in a staged rollout: Play Console → Release → **Halt rollout**. No new
   installs or updates receive it.
2. Ship a fix as a new build with a higher version code (EAS increments it automatically).
3. If the app breaks only because the backend changed, roll the backend back (§2); the old app
   keeps working only if the API stayed compatible. That is why database functions are added, not
   changed incompatibly, while older app versions are in use.
4. There are no over-the-air updates in this build (no `expo-updates`), so every fix is a store
   release.

## 7. After any rollback

Write the incident note (`INCIDENT_RESPONSE.md` §5) within two working days: what broke, why tests
did not catch it, and the test added so it cannot recur.
