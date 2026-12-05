# QA report: migrations, journeys, security, accessibility, performance (release Phase 6)

Written for: the product owner and whoever signs off the release candidate.

Date: 2026-12-06. Branch: `release/mvp-rc`.

## Summary

| Area | State |
|---|---|
| Automated tests | **All pass**: 305 database, 167 portal, 132 Android app, 29 shared, 4 i18n, 5 design-token; 56 browser tests on the production build |
| Security tests named in the release brief | **All 11 covered by automated tests** (§3) |
| Web accessibility (signed-out pages) | **No WCAG 2.2 A/AA violations** on 7 pages (axe-core, in CI) |
| Web performance | Sign-in pages cut from 439 KB to 253 KB in this phase; budgets enforced in CI |
| Slow network and error states | Sign-in readable in about 2.5 s on a ~400 kbit/s connection; a dropped connection gives a readable, recoverable message |
| Hosted development database | **5 migrations not applied** (needs the owner's go-ahead, §1) |
| Hosted end-to-end journeys | **Not run**: they depend on §1 and on synthetic accounts (§4) |
| Android TalkBack, large text, low-end phone | **Not run**: needs a person with a device (§5) |
| Backup restore | Local schema rebuild passes; **hosted drill not run** (`BACKUP_AND_RESTORE.md`) |

**Verdict for Phase 6:** the code is release-candidate quality on every check that can run on this
machine. Three checks need people or access this run did not have: the hosted migration, the hosted
journeys, and device testing. They are in `HUMAN_ACTIONS_REQUIRED.md`, and they block launch.

## 1. Migrations: local and hosted

| Comparison | How | Result |
|---|---|---|
| Local history: 35 migrations apply cleanly in order and the seed loads | `packages/db-tests` boots every migration from scratch (PGlite, Postgres 17) on every test run | Pass |
| Application types and SQL agree | The app's types live in `packages/shared` (no generated types). `parity.test.ts` checks every enum, the job, application and order state machines, the Admin and company permission matrices, and the job edit-lock rules against Postgres. | Pass (15 tests) |
| Row Level Security and functions | `rls.test.ts` (31 tests); every `security definer` function pins `search_path` (261 of 261) | Pass |
| Hosted history (`sfxsorstymeppuheclem`) | `npx supabase migration list` (read-only) | Hosted is at `20261205001100`. **5 pending**, listed below. |
| Dry run against hosted | `npx supabase db push --linked --dry-run` (read-only) | Lists exactly the 5 migrations below; no seed, no roles |
| Hosted schema diff | `supabase db diff --linked` | **Not run**: needs Docker, which is not installed on this machine |

**Pending on the hosted development project:**

| Migration | What it adds | Destructive operations |
|---|---|---|
| `20261205001200_applicant_tracking` | Applicant pipeline, notes, interviews, CV access log | None |
| `20261206000100_admin_ops_enums` | New enum values for the admin console | None (enum values cannot be removed later; that is expected) |
| `20261206000200_admin_operations` | Admin operations RPCs; backfills `data_requests.due_at` | Backfill of a new column only; `candidate_profiles.mobile_e164` becomes nullable (relaxes a constraint, deletes nothing) |
| `20261206000300_employer_insights` | Dashboard KPIs, analytics, notification inbox RPCs | None |
| `20261206000400_integrations` | Refund webhooks, refund reconciliation, scheduled-job health, delivery log | None |

**Why they were not applied:** `npx supabase db push --linked` was refused by this session's
safety checks as an action that needs explicit approval. Not working around a refusal is the right
behaviour. Note also that the Supabase CLI labels this project's main branch "production". That is
Supabase's naming for a project's default branch. The release brief names `sfxsorstymeppuheclem` as
the **development** project, but the owner should confirm that before running the push.

**To apply (owner, or an engineer with the owner's approval):**

```sh
npx supabase link --project-ref sfxsorstymeppuheclem   # confirm the ref first
npx supabase migration list                             # expect the 5 above as local-only
npx supabase db push --linked --dry-run                 # must list exactly those 5
npx supabase db push --linked
npx supabase migration list                             # all 35 on both sides
```

Then check, as service role: `select public.scheduled_jobs_status();` returns `pg_cron: true` and
six `samarth-*` jobs.

## 2. Automated test inventory

| Suite | Count | What it covers |
|---|---|---|
| `packages/db-tests` | 305 | Every RPC, RLS policy, grant, state machine, rate limit, payment, refund, reward and audit path, on a real Postgres |
| `apps/portal` unit | 167 | Server actions, adapters (payments, email, SMS, push, Sentry), CSP, env validation, redaction, host routing |
| `apps/employee` (Jest) | 132 | Screens, onboarding, apply, rewards, notifications, contrast (44 checks) |
| `packages/shared`, `i18n`, `design-tokens` | 38 | Shared rules, message parity and placeholders, token sizing |
| `apps/portal/e2e` (Playwright, production build) | 56 | Host separation, auth pages, headers, CSP, webhooks, scheduler secret, accessibility (7), performance (3), slow network and errors (2) |
| Repository checks | n/a | Design-system sync, i18n completeness, auth config, client-secret scan, typecheck, lint |

Run everything with `pnpm check`, then `pnpm build:portal` and
`pnpm --filter @samarth/portal exec playwright test`.

## 3. Security tests named in the release brief

| Required test | Automated test (file › test) |
|---|---|
| Employer A cannot see Employer B data | `rls.test.ts` › "an employer sees only their own company, jobs and applications"; `applicant-tracking.test.ts` › "refuses other companies…" |
| Recruiter cannot see unassigned jobs or applicants | `company-team.test.ts` › "recruiters and hiring managers see only their own or assigned jobs and applicants"; `applicant-tracking.test.ts` › "Owner and HR Admin see every applicant; assigned roles see only their jobs" |
| Employer cannot access unrestricted candidate profiles | `rls.test.ts` › "employers cannot read candidate profiles, files, consents or preferences — even of their applicants"; "the candidate database package is never visible or purchasable" |
| CV download is authorised, private and logged | `applicant-tracking.test.ts` › "authorises team members who may see the applicant and logs every access", "refuses other companies, unassigned members…", "limits downloads per login per day"; `rls.test.ts` › "employers and other candidates cannot read a CV object"; Admin: `admin-operations.test.ts` › "CV access needs a reason, returns the private path and is logged" |
| Candidate cannot alter application status | `rls.test.ts` › "candidates cannot submit applications directly", "submitted application data is immutable", "client roles have no write grant on any status, payment or moderation column" |
| Referral rewards cannot be manipulated by the client | `rewards.test.ts` › "clients cannot read or write the rewards tables; the ledger is append-only", plus the burst, cluster and monthly-cap holds |
| Admin requires valid role and MFA | `rls.test.ts` › "read access requires MFA and an active Admin"; `identity.test.ts` › admin rights "are lost when the admin is deactivated or suspended"; `e2e/admin-login.spec.ts` › "the console stays behind MFA" |
| Signed-out visitors cannot access protected functions | `rls.test.ts` › "anon can only read reference data and public settings"; `e2e/shell.spec.ts` › "sends signed-out visitors from protected pages to sign-in"; `e2e/billing.spec.ts`; `e2e/integrations.spec.ts` (job runner 404 without secret) |
| Suspended accounts are blocked | `admin-operations.test.ts` › "a suspended candidate cannot browse"; `rls.test.ts` › "a suspended company loses applicant access (D-50)", "jobs of a suspended company disappear from discovery" |
| Payment webhook replay cannot duplicate transactions | `checkout-payments.test.ts` › "duplicate deliveries are no-ops; a second, different payment is flagged, never auto-refunded"; `integrations.test.ts` (refund events, duplicate delivery) |
| Fake payments cannot run in production | `apps/portal/test/billing-policies.test.ts` › "refuses fake payments in production, even when the provider is left unset" |

The wider security review, including the changes made in this phase (HttpOnly session cookies,
HSTS), is in `SECURITY_REVIEW.md`.

## 4. End-to-end journeys on the hosted development project

**Not run in this phase.** The journeys need the 5 pending migrations (applicant tracking, admin
operations and insights do not exist on the hosted database yet) and synthetic accounts whose
credentials were not available to this session. Each step is covered by database and unit tests
(§2); the hosted run proves the deployed pieces work together.

**Rules for the run:**
- Use synthetic accounts only: `@example.test`-style emails you control, and the fictional test
  numbers `+91 99999 000xx` with fixed OTPs (as in `supabase/config.jsonc`; on the hosted
  development project they are set under Authentication → Providers → Phone → test numbers). No real people's data.
- **The synthetic employer blocked in an earlier test must stay blocked.** Do not reactivate it;
  use a new synthetic employer for the employer journey. Check at the end that it is still blocked.
- Payments: `PAYMENT_PROVIDER=razorpay_test` with test keys, or `fake`. Never live keys.
- During the employer sign-in, check in browser DevTools → Application → Cookies that the session
  cookie shows HttpOnly, Secure (on https) and SameSite=Lax.

| Journey | Steps | Result |
|---|---|---|
| Candidate (Android preview build) | Register with a test number → OTP → complete profile (15 steps) → search → save a job → apply → track the application → share referral code → a second test account signs up with it and completes its profile → referral shows ₹20 pending | Not run |
| Employer (app host) | Register → confirm email → create company → Admin verifies it → create job → choose package → test payment → job goes live → the candidate's application arrives → view candidate and CV → shortlist → schedule interview → select | Not run |
| Admin (admin host) | Sign in → MFA → dashboard → verify employer → review a job report → moderate a live revision → suspend and reactivate a test account or job → review the test payment → request and approve a refund → review a referral payout → process a data request → find each action in the audit log | Not run |

Record date, build, tester and the result of each step in this table when it is run.

## 5. Accessibility

**Web, automated:** `e2e/accessibility.spec.ts` runs axe-core 4.14 with the WCAG 2.0, 2.1 and 2.2
A and AA rules on the 7 pages reachable without a session (app sign-in, register, forgot password,
check email, not found; admin sign-in, admin forgot password). **0 violations** at any impact level.
The test checks that axe really evaluated the page, and fails on any serious or critical
violation.

**Web, signed-in pages: manual checklist** (needs a session on a hosted environment):
1. Keyboard only: reach every control on the dashboard, job form, applicant list and pipeline,
   checkout, team and settings; focus is always visible; dialogs trap and return focus; Escape
   closes them.
2. Screen reader (NVDA with Firefox, or VoiceOver with Safari): page titles, headings, table
   headers, form errors announced, and toast and status messages announced.
3. Zoom to 200% and reflow at a 320px-wide window: no horizontal scrolling of text, no hidden
   actions.
4. Run the axe browser extension on each signed-in page; fix anything serious or critical.

**Android:** contrast and touch targets are automated (`EMPLOYEE_APP_QUALITY.md` §2). TalkBack and
largest-font checks need a device; the list is in that document.

## 6. Performance

**Web: measured on the production build** (`e2e/performance.spec.ts`, bytes over the wire):

| Page | JavaScript | Total | Requests | Budget (fails CI above) |
|---|---|---|---|---|
| App sign-in | 161 KB | 253 KB | 19 | JS 200 KB, total 320 KB, 30 requests |
| App register | 161 KB | 252 KB | 17 | same |
| Admin sign-in | 161 KB | 252 KB | 17 | same |

**Fixed in this phase:**
1. The brand logo on the sign-in, register and setup pages and in the sidebar declared its source
   size (1662 px), so the browser downloaded a 1920 px image (76 KB) to show it 200 px wide. The
   components now declare the size they are shown at, so the image is a few KB. The design is
   unchanged.
2. The Telugu font (about 120 KB) was preloaded on every page. It now loads only when Telugu text
   is on the page. The font's `unicode-range` already ensured that; the preload defeated it.

Together these cut the sign-in page from 439 KB to 253 KB.

**Slow network** (`e2e/resilience.spec.ts`): at about 400 kbit/s with 400 ms round trips, the
sign-in heading is readable after about 2.5 s and the page is fully loaded after about 6 s
(budgets 6 s and 15 s).

**Error states:** a connection dropped while signing in shows "Something went wrong" and "We
couldn't load this. Your information is safe. Please try again." with a Try again button that brings the form back. No blank
page, no script error, and the password never appears in the page or the address. Other error
states covered by tests: wrong password, expired email link, unknown pages (404), invalid webhook
signatures, and the job runner without its secret.

**Android:** see `EMPLOYEE_APP_QUALITY.md` §3. Cold start and list scrolling on a low-end phone are
manual checks.

## 7. Backup and recovery

See `BACKUP_AND_RESTORE.md`. The local rebuild from migrations passes. The hosted restore drill was
not run: this machine has no Docker or Postgres client tools, and the drill needs the owner's
choice of Supabase plan. **No successful hosted recovery is claimed.**
