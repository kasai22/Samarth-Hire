# Release checklist

Written for: the person running a release (first launch and every release after). Copy this list
into the release issue and tick each line with evidence (a link, a screenshot, a name).

## A. First launch only (once)

Everything in `HUMAN_ACTIONS_REQUIRED.md` marked "blocks launch" is done. In particular:

- [ ] Production Supabase project created in the agreed region, PITR on, `pg_cron` enabled
- [ ] Migrations applied to production; production reference data loaded (D-115); **no** `seed.sql`
- [ ] Hosted restore drill done and recorded (`BACKUP_AND_RESTORE.md` §6)
- [ ] Legal documents approved and published; Admin → Settings → Policy links filled in
- [ ] Support contact set (Admin → Settings → Support contact)
- [ ] Refund policy (D-33), prices and GST (D-07) approved and entered (Admin → Packages)
- [ ] Payment gateway decision: live mode built, reviewed and approved in writing, **or** launch
      without paid posting (owner's decision)
- [ ] Email provider on, domain verified (SPF, DKIM, DMARC), custom SMTP on in Supabase
- [ ] SMS: DLT registration done, provider on, Send SMS hook set, CAPTCHA decision made
      (`SECURITY_REVIEW.md` R-2), test numbers removed
- [ ] Push: Firebase project and FCM credentials in EAS
- [ ] Error reporting and uptime monitoring on, alerts reaching the on-call phone
- [ ] Telugu reviewed by a named native speaker and imported (`pnpm i18n:check --strict` passes)
- [ ] Admin account created on production with TOTP MFA; idle timeout set (D-96)
- [ ] DNS for the app and admin hosts; both health URLs answer over https
- [ ] Razorpay webhook registered for production
- [ ] Hosted end-to-end journeys passed on the production-like environment (`QA_REPORT.md` §4)
- [ ] Device checks passed (TalkBack, largest font, low-end phone, CV upload after the storage
      permission change)
- [ ] Play Console: app created, store listing, data safety form, content rating, privacy policy
      URL, internal testing track (`ANDROID_RELEASE.md`)

## B. Every release

**Before**
- [ ] Release pull request reviewed and merged to `main`; CI green (checks, portal build and browser
      tests, secret scan)
- [ ] `pnpm check` and `pnpm e2e:portal` pass on the release commit
- [ ] Release tagged `vX.Y.Z`
- [ ] Migrations, if any: on the development project for at least a day; expand-only, or the
      contract step is safe because no running code needs the removed part
- [ ] Restore point confirmed (PITR on, or a fresh backup)
- [ ] Release notes written in plain language (employers and candidates)
- [ ] Someone available to watch for the next hour

**Deploy**
- [ ] Migrations applied (`DATABASE_MIGRATIONS.md` §4), dry run read first
- [ ] Portal deployed from the tag (`DEPLOYMENT.md` §6)
- [ ] Android: production build from the tag (`eas build --profile production`), uploaded to the
      **internal** track first, then closed or production track with a staged rollout

**After**
- [ ] Smoke tests:
  - [ ] both health URLs
  - [ ] employer sign-in
  - [ ] Admin sign-in with MFA
  - [ ] app sign-in with OTP
  - [ ] job search
  - [ ] a test-mode checkout on preview
- [ ] run-jobs answers 200; `scheduled_jobs_status()` shows recent successful runs
- [ ] No new errors in the error reporter after 30 minutes
- [ ] Android vitals checked after 24 hours (crash rate, ANRs) before widening the rollout
- [ ] Release logged: version, date, migrations, who released, smoke results

**If anything fails:** `ROLLBACK.md`.
