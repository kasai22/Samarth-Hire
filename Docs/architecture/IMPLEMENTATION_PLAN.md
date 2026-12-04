# Samarth MVP — Phased Implementation Plan

Rule: no slice starts while the previous critical slice has failing tests or a broken build (master prompt §9).

Platform rule (D-107): every admin slice (A1–A7) is delivered in the admin web console of `apps/portal` on the admin host. No slice creates an Admin Android, iOS or React Native application; employee-app slices never add admin features. Admin access model (D-109): one Admin role with full permissions; no slice adds admin roles, role assignment or admin user management (A1's multi-role and admin-users work is withdrawn from the MVP). Each slice ends with a report covering changed files, commands run, test results, preview instructions and traceability updates.

## Phase 0 — Inspect and plan ✅ (this delivery; docs only)
Outputs: `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`, `../Requirements/REQUIREMENTS_TRACEABILITY.md`, `../Requirements/DECISIONS_AND_ASSUMPTIONS.md`, `../design-system/IMPLEMENTATION_MAP.md`.
**Gate:** your approval, plus answers to Q1–Q3.

## Phase 1 — Foundation
| Step | Work | Depends on | Test gate |
|---|---|---|---|
| 1.1 | `git init`, `.gitignore` (env, builds, `.expo`, `.next`, secrets), pnpm workspace, `tsconfig.base` strict, ESLint (incl. server-only import guard and no-service-role-in-client rule), Prettier, commit hooks | Q3 | `pnpm lint`, `pnpm typecheck` pass on empty workspace |
| 1.2 | `packages/design-tokens` + `scripts/sync-design-system.ts` + icon generator | 1.1 | checksum test; snapshot of generated tokens |
| 1.3 | `packages/shared`: enums, zod schemas, state machines (job, application, order), pricing/tax, permission matrix, event catalog | 1.1 | Vitest ≥ 95% branch coverage on state machines and pricing |
| 1.4 | `packages/i18n` skeleton (en complete, te keys) + parity check | 1.1 | `pnpm i18n:check` |
| 1.5 | Supabase project config (local per Q1), migrations: schema, enums, RLS, helpers, role trigger, custom access token hook, storage buckets and policies, audit tables, pg_cron jobs; `seed.sql` with **fictional** dev data (Vizag localities flagged per D-36, multi-sector taxonomy, packages at proposed prices, demo employers/jobs/candidates) | 1.3 | `supabase db reset` clean; pgTAP: RLS default-deny on every table, role assignment, audit append-only, candidate-database guard |
| 1.6 | `apps/portal` Next.js shell: host split middleware, `(auth)/(employer)/(admin)` layouts with SideNav, error boundaries, DS CSS + fonts, i18n provider, env validation (zod), logger with redaction, adapter interfaces (payments/email/sms/push/analytics/errors) with Console/Fake implementations | 1.2–1.5 | `pnpm --filter portal build`; Playwright smoke: both hosts render, admin routes 404 on app host |
| 1.7 | `apps/employee` Expo shell: Expo Router, 4-tab BottomNav, theme + fonts, i18n, Supabase client with encrypted session storage, TanStack Query, error boundary, offline banner | 1.2–1.5 | `jest-expo` smoke; app boots on emulator/Expo Go (Q2) |
| 1.8 | CI (GitHub Actions): install, lint, typecheck, unit, i18n parity, token checksum, gitleaks, Supabase local + pgTAP, portal build, Playwright smoke | 1.1–1.7 | green pipeline |
| 1.9 | `.env.example` (placeholder names only), README with setup commands | all | fresh clone → running in documented steps |

**Exit:** all three shells boot locally against the local DB, with role-protected empty routes and CI green.

## Phase 2 — Vertical slices
| Slice | Scope (PRD IDs) | Depends on | Exit test gate |
|---|---|---|---|
| S1 Auth & roles | EMP-001/003/004/021, EMPLOYER-001/002/003, ADMIN-001 (login/MFA/invite), ADMIN-013 base | Phase 1 | E2E-M OTP login with a test number; E2E-W register → Mailpit verify → login → reset; admin invite → TOTP enrol; pgTAP role isolation; employer cookie rejected on admin host |
| S2 Candidate profile + CV | EMP-005/006/007/008/020 | S1 | profile without CV saves; CV upload/replace/delete; storage RLS cross-user denial; completion indicator |
| S3 Taxonomy, feed, search, detail, saved | EMP-002/009/010/011/018 | S1 (+ seed) | guest browse; filters combine; zero-results reset; expired/paused jobs excluded; EXPLAIN uses indexes |
| S4 Apply & tracking, report | EMP-012/013/014/015/019 | S2, S3 | apply happy path; duplicate/double-tap returns existing; apply after expiry rejected; candidate sees only own; report dedupe |
| S5 Company profile & job drafting | EMPLOYER-004/005/006/007/008/017 | S1 | Vizag-only locality enforced; draft invisible to candidates; field-level validation; Coming Soon page has no controls |
| S6 Packages, checkout, sandbox payment | EMPLOYER-009/010 | S5 | server-side pricing/GST; single order per idempotency key; fake success/failure/cancel; Razorpay test-mode smoke (if keys provided) |
| S7 Verified payment → publication; manage jobs | EMPLOYER-011/012/013/018 (payment emails)/019 | S6 | return URL alone never publishes; delayed, duplicate and invalid-signature webhooks; amount mismatch → exception; paid-but-publish-failed retry → exception; expiry cron; pause/resume/close/renew; credits atomic; billing + receipt |
| S8 Applicant management + notifications | EMPLOYER-014/015/016/018/020/021, EMP-015/016/017 | S4, S7 | cross-company denial on list, detail and signed URL; CV link expires and access logged; transition matrix; status → one push + inbox item; email failure does not roll back; dashboard counts |
| S9 Admin operations | ADMIN-002…012, 014 | S1–S8 | permission matrix per role; suspend/hide/remove/restore with reason + audit; report lifecycle; refunds restricted and idempotent; taxonomy/package edits reflected without release; metrics equal source counts; export logged |
| S10 Bilingual, accessibility, hardening | EMP-001 completion, PLT-02, NFRs | all | i18n parity 100%; axe zero serious issues; TalkBack pass on critical flows; rate limits verified; no PII in logs (log scan test); performance smoke against D-24 |

## Phase 3 — Release hardening
PRD §21 acceptance tests run end-to-end on staging (Razorpay test mode, allow-listed SMS). Full payment matrix: success, failure, pending, delayed, duplicate, refund. Cross-employer isolation pen-test checklist (ASVS L1). Native Telugu review. Backup restore drill. Deliverables: release checklist, known-issues list, deployment guide, operational runbook (moderation, payment exceptions, data requests), Play Store internal track build.

## External dependencies (owner → needed by)
| Dependency | Owner | Needed by |
|---|---|---|
| Docker or hosted dev Supabase (Q1) | You | Phase 1.5 |
| Expo account / Android SDK (Q2); Firebase project for FCM | You | Phase 1.7 / S8 |
| Razorpay test keys (merchant onboarding for live) | Finance | S6 (test) / go-live (live) |
| SMS provider + DLT registration | Business/Ops | go-live (dev uses test numbers) |
| Email provider + verified sending domain | Eng/Business | staging |
| Telugu strings from a native reviewer | Product | S10 |
| Legal texts, refund policy, retention periods | Legal/Finance | go-live |
| Locality/PIN list confirmation | Ops | go-live |
| Logo SVG masters, mark-only, reversed, app icon | Design | release build |
| Hosting approval (Supabase prod, Vercel/Node host, EAS) | Business | staging |
