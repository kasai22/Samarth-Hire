# Samarth MVP — Architecture (Phase 0 proposal)

Status: **Proposed — awaiting approval.** No application code has been written.
Inputs: PRD v1.0 (authoritative for behaviour), BRD v1.0, PID v0.9, `Docs/Samarth_Claude_Code_Master_Build_Prompt.md`, `Design System/`.
Related: [REQUIREMENTS_TRACEABILITY.md](../Requirements/REQUIREMENTS_TRACEABILITY.md) · [DECISIONS_AND_ASSUMPTIONS.md](../Requirements/DECISIONS_AND_ASSUMPTIONS.md) · [IMPLEMENTATION_MAP.md](../design-system/IMPLEMENTATION_MAP.md) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)

---

## 1. Repository inspection (what exists today)

| Item | Finding | Consequence |
|---|---|---|
| Application code | None. Repo has only `Docs/` and `Design System/`. | Greenfield: use the master prompt's preferred stack. |
| Git | Not a git repository. | `git init` in Phase 1 (with approval). |
| Requirements | `Docs/Requirements/*.docx.pdf` (PDF exports, not .docx). Extracted with `pdftotext`; PRD tables needed raw-mode extraction to recover priority columns. | Read fully; IDs and priorities verified. |
| Design system | `Design System/` — tokens (`tokens.json`, `tokens.css`, DTCG Figma export), 43 CSS-only components in `components/bundle.css` (`sm-*` classes), 49 SVG icons, 1 raster logo, `patterns.md`, `README.md`. **No JS components, no React.** | Web: wrap the existing CSS classes in React components. Android: re-implement the same tokens and anatomy in React Native. |
| Toolchain | Node 24.18, npm 11.16, git 2.55. **Missing:** pnpm, Docker, Supabase CLI, Java/Android SDK. | pnpm via corepack/npm. Local Supabase needs Docker *or* a hosted dev project (see open question Q1). Android needs EAS cloud builds *or* Android Studio (Q2). |

No existing stack has to be kept, so the master prompt's baseline is used with **one justified adjustment** (§3.3: the integration server lives in Next.js route handlers, not Supabase Edge Functions).

---

## 2. System context

```
                ┌──────────────────────────┐        ┌───────────────────────────┐
 Candidates ──▶ │ apps/employee (Expo RN)  │        │ apps/portal (Next.js)     │ ◀── Employers  (app host)
 (Android)      │ Android-first            │        │  ├─ (employer) route group│ ◀── Admins     (admin host, MFA)
                └───────────┬──────────────┘        │  ├─ (admin)    route group│
                            │ supabase-js (JWT)     │  └─ /api/v1 route handlers│ ◀── Razorpay webhooks
                            │ RLS + RPC only        │     (integration server)  │ ◀── Supabase Auth SMS hook
                            ▼                       └───────────┬───────────────┘ ◀── pg_cron → /internal/run-jobs
                ┌──────────────────────────────────────────────▼──────────────────────────┐
                │ Supabase                                                                  │
                │  Postgres: tables + RLS + SECURITY DEFINER RPCs + state-machine triggers  │
                │  Auth: phone OTP (candidates) · email+password (employers, admins) · TOTP │
                │  Storage: private `candidate-files`, public-read `company-logos`          │
                │  pg_cron: job expiry, outbox kick, payment reconciliation                 │
                └──────────────────────────────────────────────────────────────────────────┘
   Adapters (in portal server only):  PaymentProvider (Razorpay | Fake) · EmailProvider (Resend|SMTP|Console)
                                       SmsProvider (MSG91|Twilio|Console) · PushProvider (Expo Push → FCM)
                                       Analytics (Postgres|PostHog|Noop) · ErrorReporter (Sentry|Console)
```

**Rules that hold everywhere**
1. **Postgres is the authority** for ownership, visibility, state transitions, duplicates and payment-driven publication. UI checks are only conveniences.
2. **Secrets live only on the server**: the Supabase service role, Razorpay key secret, webhook secrets, the SMS/email API keys and the Expo access token. Clients hold only the Supabase anon key, the Razorpay `key_id` and the Sentry DSN.
3. **The service role is used only in** `apps/portal/src/server/**` for webhooks, outbox dispatch, signed URLs, admin invites and refunds. It is never used in route components or client bundles. A lint rule plus a CI grep enforce this.
4. **The mobile app needs no custom HTTP API.** It talks to Supabase directly. RLS and RPCs protect every operation, so the mobile release cycle is not coupled to portal deploys.

---

## 3. Application architecture

> **Approved platform split (D-107, 2026-12-04).** Employee = Android app (React Native + Expo). Employer = web (`apps/portal`, app host). Admin = **web only**, same `apps/portal` codebase on a separate admin hostname with its own login, session and TOTP MFA. There is no Admin Android, iOS or React Native app in the MVP, and none may be scaffolded without a new approved decision.
>
> **One Admin role (D-109, 2026-12-04)** with full administrative permissions; no role management or in-console admin invitations in the MVP. The Admin account is provisioned server-side once (D-108). Where this document or the permission matrix below mentions super_admin / operations / finance / analyst / support, read *the Admin* — those roles are retired for the MVP.

### 3.1 Employee Android app — `apps/employee`
- **Expo (current stable SDK) + TypeScript strict + Expo Router.** Android-only build targets in MVP; iOS out of scope (PRD §3.2).
- **Navigation:** Stack root → `(onboarding)` language → `(tabs)` with 4 tabs (Home, Find Jobs, My Applications, My Profile; D-61) rendered by the DS BottomNav. Saved jobs live inside Find Jobs. Notifications are reached from the AppBar bell (see D-13). Auth (phone, OTP) is a modal stack opened *at the moment of applying* (DS pattern, PRD §6.1).
- **Data:** `@supabase/supabase-js` + TanStack Query for caching, retries, offline-aware refetch and pagination via `useInfiniteQuery` (no full-table loads). Mutations (apply, report) carry a client idempotency key.
- **Session storage:** encrypted (D-63). AES-256-GCM via `expo-crypto`; the key lives in `expo-secure-store` (Android Keystore) and the ciphertext in `expo-sqlite`'s key-value store (`apps/employee/src/lib/encrypted-storage.ts`). Logout calls `signOut({scope:'local'})` and deletes the device push token row.
- **Push:** `expo-notifications`. The token is registered in `device_tokens`; the server sends through the Expo Push API, which uses FCM. This requires a **development build**: Expo Go cannot receive push on Android.
- **i18n:** `use-intl` (ICU) with shared catalogs from `packages/i18n`; Noto Sans + Noto Sans Telugu via `expo-font`.
- **UI:** `src/ui/*` React Native components re-implementing DS anatomy from `packages/design-tokens` (see IMPLEMENTATION_MAP). Icons are generated from `Design System/assets/Icons/*.svg` into `react-native-svg` components.
- **Files:** `expo-document-picker` → client-side type/size pre-check → upload to private bucket path `{uid}/{fileId}.{ext}` (RLS-restricted) with progress, retry, replace and delete.
- **Tests:** Jest (`jest-expo`) + React Native Testing Library for components and hooks; Maestro flows for critical journeys on emulator/device.

### 3.2 Employer + Admin web — `apps/portal`
- **Next.js App Router (current stable) + TypeScript strict.** One app, two route groups, **two hostnames**:
  - `app.<domain>` serves `(auth)` and `(employer)`.
  - `admin.<domain>` serves `(admin)` only. The proxy (`src/proxy.ts`; Next 16 renamed Middleware to Proxy) 404s admin routes on the app host and vice versa; admin pages live under an internal `/admin` tree reached only by rewrite from the admin host. Cookies are host-only, so **employer and admin sessions can never be shared** (PRD §5.2 "admin functions must be isolated"). Locally this is `localhost:3000` / `admin.localhost:3000`.
- **Auth:** `@supabase/ssr` cookie sessions. The proxy refreshes the session; roles are enforced per route group by the server Data Access Layer (`src/server/auth.ts`) and again by RLS. Admin routes also require `aal2` (TOTP MFA) and an active `admin_users` row.
- **Data access:** server components and server actions use the **user's JWT** (RLS applies). Admin pages likewise go through RLS + `has_permission()`; the service role is never used for ordinary reads.
- **UI:** React components in `src/ui/*` that render the **existing `sm-*` classes** from `Design System/components/bundle.css` and `tokens.css` (synced, not modified). Radix UI *headless* primitives (Dialog, DropdownMenu, Tabs, Tooltip, Popover) supply keyboard and focus behaviour only; they add no styling, so no second visual system. Fonts come from `next/font` (Noto Sans, Noto Sans Telugu), replacing the CSS `@import` of Google Fonts.
- **i18n:** `use-intl` (ICU; next-intl core, D-59) with the same catalogs as mobile. Locale comes from a cookie and `profiles.preferred_language`, not from the URL path (authenticated app; no SEO need).
- **Charts (admin analytics):** the DS lists charts as "not in MVP — use the dataviz palette from brand colours". A light SVG chart lib (e.g. Recharts or visx) is themed strictly from tokens. Documented as a DS gap (IMPLEMENTATION_MAP §5).
- **Tests:** Vitest (units, route handlers), Playwright (E2E for employer and admin critical paths, including the fake payment provider and the Mailpit inbox for email verification).

### 3.3 Server-side logic placement (the one deviation)

| Concern | Where | Why |
|---|---|---|
| Ownership, visibility, state transitions, duplicate prevention, order fulfilment | **Postgres** (RLS, triggers, `SECURITY DEFINER` RPCs in a non-exposed `app` schema with thin `public` wrappers) | Single source of truth for mobile and web; atomic; testable with pgTAP. |
| Third-party integrations (payments, webhooks, email, SMS hook, push dispatch, signed CV URLs, admin invites, refunds, exports) | **Next.js route handlers** `apps/portal/src/app/api/v1/**` (Node runtime) backed by `apps/portal/src/server/**` | One TypeScript runtime that imports `packages/shared` (zod schemas, state machines, money/tax) directly. Supabase Edge Functions (Deno) cannot cleanly import pnpm workspace packages, which would mean duplicating domain code. The master prompt allows "server-side/Edge Functions as appropriate". |
| Scheduled work | `pg_cron`: pure-SQL jobs (expire jobs, expire stale orders) run in-DB; `pg_net` calls `/api/v1/internal/run-jobs` (shared secret) each minute for outbox dispatch and reconciliation | No extra queue infrastructure. Locally a `pnpm worker` loop calls the same endpoint. |

### 3.4 Shared packages
| Package | Contents |
|---|---|
| `packages/shared` | Domain enums and types; **zod schemas** (candidate profile, company, job draft, job publish-readiness, report, status change); **pure state machines** (job, application, order) mirroring the SQL rules, with a shared transition fixture tested against both; money (integer paise), GST/tax calculation, Indian number formatting; permission keys and admin-role matrix; analytics event catalog and typed `track()` contract; API request/response contracts for `/api/v1`. Platform-neutral, no Node/RN imports. |
| `packages/design-tokens` | **Generated** from `Design System/tokens.json` by `scripts/sync-design-system.ts`: TS token objects (light/dark) for React Native, plus verbatim copies of `tokens.css` and `bundle.css` for the portal, with a checksum test that fails CI if they drift from the source. |
| `packages/i18n` | `en.json`, `te.json` ICU catalogs organised by surface (`common`, `employee`, `employer`, `admin`, `email`, `push`); status glossary; a missing-key check script (CI) and a runtime fallback to English that logs the key (PRD §19). |

---

## 4. Folder structure (proposed)

```
samarth/
├─ Design System/                 # SOURCE OF TRUTH — never edited by app work (see D-02 on renaming)
├─ Docs/
│  ├─ Requirements/               # PID/BRD/PRD PDFs + TRACEABILITY + DECISIONS (exists)
│  ├─ architecture/               # ARCHITECTURE.md, IMPLEMENTATION_PLAN.md, adr/
│  └─ design-system/              # IMPLEMENTATION_MAP.md
├─ apps/
│  ├─ employee/                   # Expo app
│  │  ├─ app/
│  │  │  ├─ _layout.tsx           # providers: theme, i18n, query, auth, error boundary
│  │  │  ├─ (onboarding)/language.tsx
│  │  │  ├─ (tabs)/_layout.tsx    # BottomNav: index (Home) | jobs | applications | profile (D-61)
│  │  │  ├─ (tabs)/index.tsx
│  │  │  ├─ (tabs)/jobs.tsx
│  │  │  ├─ (tabs)/applications.tsx
│  │  │  ├─ (tabs)/profile.tsx
│  │  │  ├─ jobs/[id].tsx  jobs/[id]/report.tsx  jobs/filters.tsx
│  │  │  ├─ applications/[id].tsx
│  │  │  ├─ auth/phone.tsx  auth/otp.tsx
│  │  │  ├─ profile/setup/[step].tsx  profile/edit/[section].tsx  profile/cv.tsx
│  │  │  ├─ notifications.tsx
│  │  │  └─ settings/{index,language,notifications,privacy,help,account}.tsx
│  │  ├─ src/ui/                  # RN design-system components
│  │  ├─ src/features/<feature>/  # hooks, queries, view-models per feature
│  │  ├─ src/lib/                 # supabase client, secure storage, analytics, push, errors
│  │  └─ .maestro/                # E2E flows
│  └─ portal/                     # Next.js app
│     ├─ src/app/
│     │  ├─ (auth)/{login,register,verify-email,forgot-password,reset-password}/
│     │  ├─ (employer)/{dashboard,company,jobs,jobs/new,jobs/[id],jobs/[id]/edit,
│     │  │              jobs/[id]/checkout,jobs/[id]/payment/[orderId],jobs/[id]/applicants,
│     │  │              applications/[id],billing,billing/[orderId]/receipt,
│     │  │              candidate-database,account,support}/
│     │  ├─ (admin)/admin/{login,mfa,dashboard,candidates,candidates/[id],employers,
│     │  │              employers/[id],jobs,jobs/[id],reports,reports/[id],orders,
│     │  │              orders/[id],analytics,taxonomy,packages,content,admins,audit,
│     │  │              data-requests}/
│     │  └─ api/v1/{checkout,payments/verify,webhooks/razorpay,files/signed-url,
│     │             receipts/[orderId],admin/invite,admin/refunds,admin/exports,
│     │             auth/sms-hook,internal/run-jobs}/route.ts
│     ├─ src/ui/                  # React wrappers over sm-* classes
│     ├─ src/server/              # service-role code only — server-only import guard
│     │  ├─ payments/{provider.ts,razorpay.ts,fake.ts,fulfilment.ts,reconcile.ts}
│     │  ├─ notify/{outbox.ts,push-expo.ts,email/*,sms/*,templates/*}
│     │  ├─ files/signed-url.ts  admin/*  exports/*  ratelimit.ts  logger.ts
│     ├─ src/proxy.ts             # host split, session refresh (role + aal2 gates: src/server/auth.ts)
│     └─ e2e/                     # Playwright
├─ packages/{shared,design-tokens,i18n}/
├─ supabase/
│  ├─ config.jsonc
│  ├─ migrations/                 # ordered SQL: schema, RLS, functions, cron, storage
│  ├─ seed.sql                    # dev/demo only — fictional data
│  └─ tests/                      # pgTAP: RLS isolation, transitions, idempotency
├─ scripts/                       # sync-design-system, i18n-check, gen-icons, worker
├─ .github/workflows/ci.yml
├─ .env.example  pnpm-workspace.yaml  package.json  tsconfig.base.json
```

---

## 5. Data architecture

### 5.1 Conventions
- UUID primary keys; `created_at`/`updated_at` (timestamptz, trigger-maintained); money as **integer paise** (`bigint`) + `currency char(3) default 'INR'`.
- Enum-like values as Postgres enums for **system states** (job/application/order status) and as **taxonomy codes** (FK to `taxonomy_options`) for business vocabulary, so admin can manage them without a release.
- Localisable reference data carries `label_en`, `label_te`. Employer-written content is stored as written (DS: never machine-translated).
- Schemas: `public` (tables + RPC wrappers exposed to PostgREST), `app` (private helpers, `SECURITY DEFINER` logic, not exposed), `audit` (append-only logs).
- Soft deletes only where history matters (jobs, files, accounts); immutable history tables (status history, audit, payment events) have `UPDATE/DELETE` revoked and a guard trigger.

### 5.2 Entity-relationship overview

```
auth.users 1─1 profiles (role, account_status, language)
profiles 1─1 candidate_profiles ─* candidate_preferred_categories *─1 job_categories
candidate_profiles 1─* candidate_files (cv)          profiles 1─* device_tokens, consents, notifications
companies 1─* company_members *─1 profiles(employer)   companies *─1 sectors, localities
companies 1─* jobs *─1 job_categories *─1 sectors      jobs *─1 localities *─1 cities
jobs 1─* job_versions, job_status_history, job_daily_stats, saved_jobs
jobs 1─* applications *─1 candidate_profiles           applications 1─* application_status_history
companies 1─* orders 1─* order_items *─1 packages      orders *─0..1 jobs
orders 1─* payment_transactions                        payment_events (webhook inbox, unique provider_event_id)
orders 1─* refunds                                     companies 1─* post_credits 1─* credit_ledger
reports (polymorphic target) ─* moderation_actions     admin_users 1─1 profiles(admin)
audit.audit_log, audit.data_access_log, exports, data_requests, app_settings, notification_outbox
```

### 5.3 Tables (physical design)

**Identity and roles**
| Table | Key columns | Notes |
|---|---|---|
| `profiles` | `user_id PK→auth.users`, `role user_role {candidate, employer, admin}`, `account_status {active, suspended, deletion_requested, deleted}`, `preferred_language {en,te}`, `status_reason`, `status_changed_by/at` | Created by an `auth.users` insert trigger. **Role is derived server-side**: phone identity → candidate; `raw_app_meta_data.role='admin'` (settable only via service role / invite) → admin; otherwise email → employer. Clients can never set role. |
| `admin_users` | `user_id PK`, `admin_role {super_admin, operations, finance, analyst}`, `is_active`, `invited_by`, `mfa_required default true` | Permissions resolved by `app.has_permission(perm text)` from a role→permission matrix table (`admin_role_permissions`), seeded from `packages/shared`. |
| `consents` | `id`, `user_id`, `purpose {privacy_notice, terms, application_sharing_notice, employer_terms, future_database_discovery}`, `version`, `granted bool`, `created_at` | Append-only; latest row per purpose wins. `future_database_discovery` is modelled but **no UI** in MVP (D-09). |
| `device_tokens` | `id`, `user_id`, `expo_push_token unique`, `platform`, `app_version`, `last_seen_at`, `disabled_at` | |
| `notification_preferences` | `user_id PK`, `push_application_updates`, `push_account`, `email_new_application`, `email_job_expiry`, `email_payment` | Transactional security email cannot be disabled. |

**Candidate**
| Table | Key columns | Notes |
|---|---|---|
| `candidate_profiles` | `user_id PK`, `full_name (1–80, non-blank)`, `mobile_e164` (copied from verified auth phone, read-only), `city_id`, `locality_id`, `education_code`, `experience_code`, `experience_years numeric null`, `availability_code`, `available_from date null`, `skill_codes text[]`, `skills_other text[]`, `expected_salary_min/max int null`, `salary_period`, `salary_undisclosed bool`, `shift_codes text[]`, `completion_percent int (computed)`, `completed_at`, `sharing_notice_version` | **Required for apply** (PRD §7.1): name, mobile, locality, education, ≥1 preferred category, experience, availability. **Not collected:** gender, DOB, photo (D-08, D-10). One profile per verified number (unique on auth phone). |
| `candidate_preferred_categories` | `candidate_id`, `category_id`, PK both | |
| `candidate_files` | `id`, `candidate_id`, `kind {cv}`, `storage_path`, `original_name`, `mime`, `size_bytes`, `status {uploading, active, replaced, deleted}`, `scan_status {not_scanned, clean, infected}`, `created_at`, `deleted_at` | Immutable objects; "replace" creates a new row. Partial unique index: one `active` CV per candidate. Files referenced by submitted applications are retained per D-11. |
| `saved_jobs` | `candidate_id`, `job_id`, `created_at` | |

**Employer**
| Table | Key columns | Notes |
|---|---|---|
| `companies` | `id`, `name`, `sector_id`, `contact_person`, `contact_email` (verified login email by default), `contact_phone`, `address_line`, `city_id`, `locality_id`, `pincode`, `website null`, `gstin null`, `logo_path null`, `verification_state {unverified, pending, verified, rejected}`, `account_status {active, suspended}`, `profile_completed_at` | `verification_state` drives the "Verified employer" badge only; it does **not** gate publishing (PID §10.1). Edits to name/sector/address are audited (EMPLOYER-005). |
| `company_members` | `company_id`, `user_id`, `member_role {owner}` | MVP: exactly one owner per company (D-17); table avoids a redesign for future staff seats. |

**Taxonomy and configuration**
| Table | Key columns |
|---|---|
| `cities` | `id`, `slug`, `name_en/te`, `state`, `is_active`, `is_launch_city` — only Visakhapatnam active. |
| `localities` | `id`, `city_id`, `name_en/te`, `pincode`, `sort_order`, `is_active` |
| `sectors` | `id`, `slug`, `label_en/te`, `sort_order`, `is_active` |
| `job_categories` | `id`, `sector_id`, `slug`, `label_en/te`, `sort_order`, `is_active` |
| `taxonomy_options` | `id`, `kind {education, experience_band, availability, shift, employment_type, benefit, skill, salary_period, report_reason, job_close_reason, moderation_reason}`, `code`, `label_en/te`, `sort_order`, `is_active`, `meta jsonb` — unique(kind, code). Deactivated options remain valid on historic records. |
| `packages` | `id`, `code`, `kind {single_post, featured_addon, bundle, candidate_database}`, `name_en/te`, `description_en/te`, `price_paise`, `tax_mode {exclusive, inclusive}`, `tax_rate_bps`, `validity_days`, `featured_days`, `credits`, `credit_validity_days`, `is_active`, `is_purchasable`, `sort_order` — **`CHECK (kind <> 'candidate_database' OR is_purchasable = false)`**: candidate database can never be sold, enforced in the schema. |
| `app_settings` | `key PK`, `value jsonb`, `updated_by/at` — CV max bytes, allowed MIME types, rate limits, support contacts, policy URLs, GST rate default, order-expiry minutes. Audited. |

**Jobs**
| Table | Key columns | Notes |
|---|---|---|
| `jobs` | `id`, `company_id`, `title`, `sector_id`, `category_id`, `description`, `vacancies int ≥1`, `employment_type_code`, `salary_min/max int null`, `salary_period`, `salary_disclosed bool`, `salary_not_disclosed_ack bool`, `city_id`, `locality_id`, `address_text`, `education_min_code`, `experience_code`, `shift_codes text[]`, `shift_timing text`, `working_hours text`, `benefit_codes text[]`, `benefits_other`, `skill_codes text[]`, `application_deadline date`, `status job_status`, `published_at`, `expires_at`, `first_published_at`, `featured_until`, `closed_reason_code`, `moderation_state_reason`, `version int`, `has_applications bool`, `search_doc tsvector` (generated), timestamps | Indexes: `(status, city_id, expires_at)`, `(category_id)`, `(sector_id)`, `(locality_id)`, `(salary_min, salary_max)`, `(published_at desc)`, GIN on `search_doc` and trigram on `title`. Candidate-facing reads go through the view `public_jobs` (active, launch city, company active, `now() < expires_at`) and expose **no employer contact data**. |
| `job_versions` | `id`, `job_id`, `version`, `snapshot jsonb`, `changed_by`, `created_at` | Written on every post-publication edit (EMPLOYER-013). |
| `job_status_history` | `id`, `job_id`, `from_status`, `to_status`, `actor_id`, `actor_kind {employer, admin, system}`, `reason_code`, `note`, `created_at` | Immutable. |
| `job_daily_stats` | `job_id`, `day`, `views`, `apply_starts`, `applications` | Aggregate only (no per-viewer PII); feeds employer metrics. |

**Job state machine** (enforced by trigger `app.enforce_job_transition` + RPCs; mirrored in `packages/shared/src/state/job.ts`)

```
draft ──checkout──▶ payment_pending ──verified payment──▶ active
  ▲                      │ fail/cancel/order expiry (draft kept)
  └──────────────────────┘
draft ──valid prepaid credit──▶ active
active ⇄ paused            (employer; validity clock keeps running — D-20)
active|paused ──▶ closed   (employer; terminal for applications)
active|paused ──▶ expired  (system, at expires_at = min(published_at+validity, deadline 23:59 IST))
active|paused ──▶ suspended (admin hide during investigation)  ──▶ active (restore, if not expired) | removed | expired
any except removed ──▶ removed (admin, reason required)
closed|expired ──renew (new paid order / credit)──▶ payment_pending ──▶ active (new validity period; applications retained)
```
Applications are accepted only when `status='active' AND now() < expires_at`; this is re-checked inside `apply_to_job` (PRD §19 "job expires during application").

**Applications**
| Table | Key columns | Notes |
|---|---|---|
| `applications` | `id`, `job_id`, `company_id` (denormalised for RLS), `candidate_id`, `status application_status {applied, shortlisted, contacted, interview_scheduled, selected, rejected}`, `profile_snapshot jsonb`, `cv_file_id null`, `idempotency_key`, `applied_at`, `status_changed_at`, `employer_viewed_at`, `interview_at null`, `interview_location null`, `interview_note null` | **`UNIQUE(job_id, candidate_id)`** — duplicate applies return the existing row (PRD §10.3, §19). The snapshot freezes what the employer sees (PRD §13.1). `withdrawn` is not in the MVP (D-15). |
| `application_status_history` | `id`, `application_id`, `from_status`, `to_status`, `actor_id`, `actor_kind`, `is_correction bool`, `note`, `created_at` | Immutable. The candidate sees their own rows; the employer sees rows for their company. |

**Application state machine** (`app.enforce_application_transition`)
- Forward only along Applied → Shortlisted → Contacted → Interview Scheduled → Selected; **skipping forward is allowed** (DS timeline: "skipped steps are not drawn").
- `rejected` is reachable from any non-terminal status. `selected` and `rejected` are terminal.
- **Correction** (backward or out of a terminal state) needs `is_correction = true`, a mandatory note, the company owner as actor, and a configurable window (default 7 days). It is audited and the candidate gets a neutral "status updated" notification (PRD §10.2 "controlled correction").
- Re-setting `interview_scheduled` updates the interview details and records history.
- Status changes are blocked when the company is suspended, and allowed for closed, expired or admin-removed jobs (records remain available; PRD §10.3).

**Commerce**
| Table | Key columns | Notes |
|---|---|---|
| `orders` | `id`, `order_number` (human, e.g. `SAM-2026-000123`), `company_id`, `job_id null`, `status order_status {created, pending, paid, failed, cancelled, expired, refund_pending, refunded, partially_refunded}`, `subtotal_paise`, `tax_paise`, `total_paise`, `tax_mode`, `tax_rate_bps`, `idempotency_key unique`, `paid_at`, `fulfilment_status {not_required, pending, fulfilled, failed}`, `fulfilment_attempts`, `fulfilment_error`, `exception_state {none, paid_unfulfilled, amount_mismatch, late_payment, duplicate_payment}`, timestamps | Prices are **always computed server-side** from `packages`; client amounts are ignored. |
| `order_items` | `id`, `order_id`, `package_id`, `package_snapshot jsonb`, `quantity`, `unit_price_paise`, `line_total_paise` | The snapshot preserves the price paid after a package edit. |
| `payment_transactions` | `id`, `order_id`, `provider`, `provider_order_id unique`, `provider_payment_id unique null`, `status {created, authorized, captured, failed, refunded}`, `amount_paise`, `method`, `signature_verified bool`, `error_code`, `error_reason`, `status_history jsonb[]`, timestamps | |
| `payment_events` | `id`, `provider`, `provider_event_id UNIQUE`, `event_type`, `payload_redacted jsonb`, `signature_valid`, `received_at`, `processed_at`, `processing_status {received, processed, ignored, failed}`, `error` | Webhook inbox: insert-or-ignore on `provider_event_id` makes delivery **idempotent**. |
| `refunds` | `id`, `order_id`, `transaction_id`, `amount_paise`, `reason`, `status {requested, processing, processed, failed}`, `provider_refund_id`, `requested_by`, `created_at` | Finance and super_admin only (ADMIN-009). |
| `post_credits` | `id`, `company_id`, `order_id`, `credits_total`, `credits_remaining`, `expires_at` | From bundle purchases. |
| `credit_ledger` | `id`, `post_credit_id`, `job_id`, `delta`, `reason`, `created_at` | Credit consumption uses `FOR UPDATE` and is atomic with publication. |

**Order fulfilment (single idempotent function, `app.fulfil_order(order_id, provider_payment_id, amount_paise)`)**
1. `SELECT … FOR UPDATE` the order. If it is already `paid` and fulfilled, return (duplicates are no-ops).
2. Check the amount and currency equal the order totals. On a mismatch, set `exception_state='amount_mismatch'`, do not publish, and alert admin.
3. Mark the order `paid`. Apply the entitlements in the same transaction: publish the job (`active`, `published_at=now()`, `expires_at`), set `featured_until`, grant bundle credits.
4. Write `job_status_history` and `audit_log`, and insert outbox rows for the employer email, the `payment_succeeded` and `job_published` analytics events, and featured placement.
5. If step 3 fails (e.g. the job was removed meanwhile), the order stays `paid` with `fulfilment_status='failed'`. The worker retries with backoff, then sets `exception_state='paid_unfulfilled'` for admin action (PRD §19, PID §5.4).

**Notifications, trust and safety, audit**
| Table | Key columns | Notes |
|---|---|---|
| `notifications` | `id`, `user_id`, `type`, `title_key`, `body_key`, `params jsonb` (ids and non-sensitive labels only), `link`, `read_at`, `created_at` | In-app inbox (EMP-017). |
| `notification_outbox` | `id`, `channel {push, email}`, `recipient_user_id`, `template`, `params jsonb`, `dedupe_key UNIQUE`, `status {queued, sent, failed, skipped}`, `attempts`, `next_attempt_at`, `last_error`, `created_at` | `dedupe_key` (e.g. `app:{id}:status:{historyId}:push`) prevents repeat messages on duplicate events (PRD §11.1). Send failures never roll back the business transaction. |
| `reports` | `id`, `reporter_user_id`, `reporter_role`, `target_type {job, company, candidate}`, `target_id`, `application_id null`, `reason_code`, `description`, `status {open, investigating, resolved, dismissed, escalated}`, `assigned_to`, `resolution_note`, `resolved_by/at`, `created_at` | One open report per reporter and target (dedupe). |
| `moderation_actions` | `id`, `admin_id`, `target_type`, `target_id`, `action {hide, restore, remove, suspend, reactivate, warn}`, `reason_code`, `note`, `report_id null`, `created_at` | |
| `audit.audit_log` | `id bigserial`, `actor_id`, `actor_kind`, `action`, `target_type`, `target_id`, `before jsonb`, `after jsonb`, `request_id`, `ip_hash`, `created_at` | Append-only. Covers admin actions, payment state changes, moderation, pricing/taxonomy changes, company identity edits and exports. |
| `audit.data_access_log` | `id`, `actor_id`, `subject_candidate_id`, `application_id`, `access_kind {cv_signed_url, admin_profile_view, export}`, `created_at` | "Access is logged" (PID EMR-09). |
| `data_requests` | `id`, `user_id`, `type {deletion, correction, export}`, `status {open, in_progress, completed, rejected}`, `notes`, `handled_by`, `created_at`, `completed_at` | Deletion-request pathway (master prompt A, ADMIN-004). |
| `exports` | `id`, `admin_id`, `report_type`, `filters jsonb`, `purpose`, `row_count`, `contains_personal_data bool`, `created_at` | |
| `analytics_events` | `id`, `event`, `anon_id`, `user_ref` (salted hash), `props jsonb`, `app`, `app_version`, `created_at` | Default analytics sink (adapter); props validated against the event catalog's allow-list. |
| `rate_limits` | `bucket`, `subject_hash`, `window_start`, `count` | Used inside RPCs and API routes. |

### 5.4 Row Level Security summary
All tables have RLS **enabled with default deny**. Helpers (`SECURITY DEFINER`, `STABLE`): `app.uid()`, `app.current_role()`, `app.is_active_user()`, `app.my_company_ids()`, `app.has_permission(perm)` (also requires `auth.jwt()->>'aal' = 'aal2'` and an active `admin_users` row).

| Data | anon | candidate | employer | admin |
|---|---|---|---|---|
| `public_jobs` view, active taxonomy, `cities/localities` | read | read | read | read |
| `jobs` (full row) | – | – (view only) | CRUD own company: **insert/update only while `draft`**; status changes via RPC | read all (`jobs.read`); moderation via RPC (`jobs.moderate`) |
| `candidate_profiles`, `candidate_files` | – | own row only | **none directly** — only `applications.profile_snapshot` for own company's applications | read with `candidates.read` (each view logged) |
| `applications`, `application_status_history` | – | select own; insert **only via `apply_to_job` RPC** | select where `company_id ∈ my_company_ids()`; status via RPC only | read with `applications.read` |
| `companies` | public fields via job view | – | own (update audited) | `employers.read/manage` |
| `orders`, `order_items`, `payment_transactions`, `post_credits` | – | – | select own company; **no client writes** | `payments.read`; refunds `payments.refund` |
| `payment_events`, `notification_outbox`, `rate_limits` | – | – | – | read only (`payments.read`, `ops.read`); service role writes |
| `notifications`, `device_tokens`, `saved_jobs`, `consents` | – | own | own (notifications, consents) | – |
| `reports` | – | insert own, select own | insert own, select own | `reports.manage` |
| `packages` | – | – | select active purchasable | `packages.manage` |
| `audit.*` | – | – | – | `audit.read` (no update/delete for anyone) |

**Storage**
- `candidate-files` is **private**. Candidates may `insert/select/delete` only under `{auth.uid()}/…`, MIME/size are checked by policy and by an `app_settings`-driven trigger, and there is **no select policy for employers**.
- Employer CV access goes through `POST /api/v1/files/signed-url`. It verifies the caller owns the application's company, the company is active and the application has a `cv_file_id`. It then issues a **60-second signed URL**, sends `Content-Disposition: attachment` and writes to `data_access_log`.
- `company-logos` is public-read (non-guessable path), with writes restricted to the owner.

### 5.5 Candidate database guard (BRL-10, BR-10, EMPLOYER-017)
- There is no table, view, RPC or route that lists candidates to employers. Employers can reach candidate data **only** through `applications` joined to their own `company_id`.
- The `packages` CHECK constraint makes `candidate_database` non-purchasable.
- A pgTAP test asserts that an employer JWT selects 0 rows from `candidate_profiles`, `candidate_files` and `consents`. A Playwright test asserts the Candidate Database page has no inputs, links or buttons.

---

## 6. Authentication and authorisation

| Actor | Method | Details |
|---|---|---|
| Candidate | **Mobile + 6-digit OTP** (Supabase phone auth) | SMS via the **Send-SMS Auth Hook** → `/api/v1/auth/sms-hook` (Standard Webhooks signature) → `SmsProvider` adapter (MSG91/Twilio, DLT-registered template — D-22). OTP expiry 5 min; resend cooldown 30 s (UI countdown + server check); max 5 sends/hour per number and IP, 5 verify attempts then 10-minute lockout (Supabase rate limits + hook-side `rate_limits`). Number normalised to E.164 `+91`. Changing the number needs OTP on the new number (PRD §19). OTPs are never logged. Dev: Supabase **test phone numbers** with fixed OTPs, so no real SMS is sent. |
| Employer | **Company email + password** | Supabase email/password, with **email confirmation required before first sign-in** (stricter than "before paid publishing", and compliant — D-05). Password ≥ 10 characters, strength meter, leaked-password check if the plan allows. Reset via email link; responses never reveal whether an account exists (US-ER-01). Change password requires the current password plus re-auth. No mandatory mobile OTP. |
| Admin | **Invite-only email + password + mandatory TOTP MFA** | A super admin invites via `/api/v1/admin/invite`, which sets `app_metadata.role='admin'` with the service role. There is no public sign-up path: the role trigger ignores client metadata. First login forces TOTP enrolment, and all admin RLS requires `aal2`. Inactivity timeout of 30 minutes (middleware) and admin-host-only cookies. Deactivating an admin revokes their sessions. |

**JWT claims:** a Postgres **Custom Access Token Hook** adds `user_role`, `admin_role` and `account_status`, used for routing and cheap checks. **Sensitive writes re-check `profiles.account_status` in SQL**, so a suspension takes effect immediately even before the token expires. Sessions are also revoked on suspension.

**Admin permission matrix** (from `packages/shared/permissions.ts`, seeded into `admin_role_permissions`)

| Permission | super_admin | operations | finance | analyst |
|---|---|---|---|---|
| dashboard.view, analytics.view (aggregates) | ✓ | ✓ | ✓ | ✓ |
| candidates.read (PII, logged) / candidates.manage | ✓ | ✓ | – | – |
| employers.read / employers.manage (suspend, verify) | ✓ | ✓ | read | – |
| jobs.read / jobs.moderate | ✓ | ✓ | read | – |
| applications.read (logged) / applications.intervene (correction with reason, D-39) | ✓ | ✓ | – | – |
| reports.manage | ✓ | ✓ | – | – |
| payments.read | ✓ | read | ✓ | – |
| payments.refund | ✓ | – | ✓ | – |
| packages.manage (commercial settings) | ✓ | – | ✓ | – |
| taxonomy.manage, content.manage | ✓ | ✓ | – | – |
| exports.aggregate / exports.personal_data | ✓ / ✓ | ✓ / ✓ (purpose required) | ✓ / – | ✓ / – |
| admins.manage, audit.read | ✓ | audit.read | audit.read | – |
| data_requests.manage | ✓ | ✓ | – | – |

---

## 7. API architecture

### 7.1 Postgres RPCs (called via `supabase.rpc`, JWT-scoped)
| RPC | Caller | Purpose |
|---|---|---|
| `search_jobs(q, sector_ids, category_ids, locality_ids, salary_min, experience_codes, employment_types, shift_codes, education_codes, posted_within_days, sort {relevance, newest, salary}, cursor, limit≤20)` | anon/candidate | Keyset-paginated search over `public_jobs`. Relevance = featured-active first, then preferred-category match, then recency. Uses FTS (`simple` config) + trigram so Telugu and English titles both work. |
| `get_public_job(id)` | anon/candidate | Detail. Returns a neutral `unavailable` state for paused/expired/removed jobs. |
| `get_filter_facets()` | anon/candidate | Returns only the filters with data (PRD §7.2 "filters only where data supports"). |
| `record_job_view(job_id)` | anon/candidate | Increments `job_daily_stats`; rate-limited. |
| `apply_to_job(job_id, idempotency_key)` | candidate | Checks: active account, required profile fields, job applicable, not duplicate (returns the existing row), rate limit. Writes snapshot + history + outbox. |
| `toggle_saved_job(job_id)` · `mark_notifications_read(ids[])` | candidate | |
| `submit_report(target_type, target_id, reason_code, description, application_id?)` | candidate/employer | Dedupe + rate limit. |
| `request_account_deletion(reason)` | candidate/employer | Creates a `data_requests` row and sets `account_status='deletion_requested'`. |
| `employer_job_action(job_id, action {pause, resume, close}, reason_code?)` | employer | State machine. |
| `employer_update_job(job_id, patch)` | employer | Post-publication edits: non-material fields only once `has_applications`; writes a version (D-16). |
| `employer_set_application_status(application_id, to_status, note?, interview?, is_correction)` | employer | State machine + history + outbox (push to candidate). |
| `employer_mark_application_viewed(application_id)` | employer | Sets `employer_viewed_at` for the funnel. Not a candidate-visible status. |
| `publish_with_credit(job_id)` | employer | Atomic credit consume + publish. |
| `employer_dashboard()` | employer | Own-company aggregates. |
| `admin_*` (`set_account_status`, `moderate_job`, `update_report`, `set_company_verification`, `upsert_taxonomy`, `reorder_taxonomy`, `upsert_package`, `update_setting`, `dashboard_metrics(filters)`, `handle_data_request`) | admin | Every one checks `has_permission`, requires a reason where the PRD says so, and writes `audit_log`. |

### 7.2 HTTP route handlers (`apps/portal/src/app/api/v1`)
| Endpoint | Auth | Behaviour |
|---|---|---|
| `POST /checkout` `{jobId, packageCodes[], idempotencyKey}` | employer (email verified, company complete, active) | Validates job readiness (zod + SQL), prices from DB, creates the order and items, calls `PaymentProvider.createOrder`, moves the job to `payment_pending`. Reuses an open order for the same job and selection. Returns the checkout params (public key id, provider order id, amount). Rate-limited. |
| `POST /payments/verify` `{orderId, providerPaymentId, providerOrderId, signature}` | employer | HMAC signature check **and** a provider API fetch confirming `captured` with the correct amount, then `fulfil_order`. The browser return alone never publishes. |
| `GET` order status | employer | Read via RLS (`orders` select) for the "Confirming your payment" poll. No custom endpoint is needed. |
| `POST /webhooks/razorpay` | provider signature (`X-Razorpay-Signature`) | Verify, insert-or-ignore into `payment_events`, process `payment.captured`/`order.paid`/`payment.failed`/`refund.*` through the same idempotent functions, and return 200 quickly. |
| `POST /files/signed-url` `{applicationId}` or `{fileId}` (own CV) | employer / candidate | Authorisation check → 60-second signed URL + `data_access_log`. |
| `GET /receipts/[orderId]` | employer (own) / admin | HTML receipt (print to PDF). A GST tax invoice depends on D-07. |
| `POST /admin/invite`, `POST /admin/refunds`, `POST /admin/exports` | admin + permission + aal2 | Service-role operations with audit. Exports need a stated purpose; personal-data exports need a confirmation step and are logged. |
| `POST /auth/sms-hook` | Supabase hook secret | Sends the OTP through the SmsProvider. Never logs the OTP. |
| `POST /internal/run-jobs` | shared secret (pg_net / local worker) | Outbox dispatch (push/email with retries), fulfilment retries, payment reconciliation (pending > 15 min → provider status check), expiry reminders (T-3 days email). |

Every handler: zod-validated input, a typed result `{ok, data} | {ok:false, code, messageKey}`, a request id, structured logs with redaction, and rate limiting.

### 7.3 Payment provider abstraction
```ts
interface PaymentProvider {
  id: 'razorpay' | 'fake';
  createOrder(i: {orderId; amountPaise; currency; receipt; notes}): Promise<{providerOrderId; checkout: ClientCheckoutParams}>;
  verifyCheckoutSignature(i: {providerOrderId; providerPaymentId; signature}): boolean;
  fetchPayment(providerPaymentId): Promise<{status; amountPaise; method; orderId}>;
  verifyWebhook(rawBody: string, headers): boolean;
  parseWebhook(rawBody): NormalisedPaymentEvent;      // {eventId, type, providerOrderId, providerPaymentId, amountPaise, status}
  refund(i: {providerPaymentId; amountPaise; notes}): Promise<{providerRefundId; status}>;
}
```
- `RazorpayProvider` runs in **test mode only** until merchant onboarding (D-06). Keys come from env; there are no fallbacks.
- `FakeProvider` (dev and CI only; it refuses to load when `NODE_ENV=production` or `APP_ENV=prod`) offers a dev page that simulates success, failure, cancel, **delayed webhook**, **duplicate webhook** and **amount mismatch**, signed with a local secret so the real verification code paths run.

### 7.4 Notifications
| Event | Channel | Template rules |
|---|---|---|
| Application submitted | in-app toast + inbox (candidate) | Job title, employer, date |
| Application status changed | Android push + inbox (candidate) | "Your application for {jobTitle} was updated" + status. **No employer notes or candidate PII** in the push preview. |
| New application | email (employer) | Job title + secure link to the applicant list. **Candidate name is omitted from the subject**; no CV attachment (PRD §11). |
| Payment success / job published | email + dashboard banner | Order number, amount, job title, validity, manage link |
| Payment failed | dashboard banner (+ email if the page was abandoned) | "No money was taken. Your draft is saved." |
| Job expiring (T-3 days) / expired | email | Renew link |
| New report / payment exception | admin dashboard counters (+ optional email) | Severity summary |
| Account suspended / reactivated | email (employer), push + inbox (candidate) | Neutral wording |

Delivery is asynchronous through `notification_outbox` with retries (exponential backoff, max 6) and dedupe keys. A failure never rolls back the business transaction. Unregistered Expo tokens get `disabled_at` set.

---

## 8. Cross-cutting concerns

| Concern | Approach |
|---|---|
| Validation | zod in `packages/shared` on client and server. SQL `CHECK`s and triggers are the final authority. |
| Errors | RN error boundary per tab + global; Next `error.tsx` per route group. User copy comes from i18n keys and follows the DS voice ("No money was taken…"). Errors are never swallowed: they go to the `ErrorReporter` adapter. |
| Logging | `pino` with a **redaction list**: `otp`, `token`, `password`, `authorization`, `signature`, `key_secret`, `mobile`, `email`, `full_name`, `profile_snapshot`, `cv*`. Request ids are propagated. |
| Rate limiting | OTP (Supabase + hook), sign-in (Supabase), `apply_to_job`, `submit_report`, `/checkout`, `/files/signed-url`, `record_job_view` through `app.rate_limit(bucket, subject, limit, window)`. |
| Analytics | `track(event, props)` adapter. Event names and allowed props are type-checked from the catalog (PRD §16.1 + master prompt §8 + PID §13.2, unified in TRACEABILITY §6). Never includes OTP, password, CV content, phone, email or names. User ids are salted-hashed. The default sink is Postgres; PostHog or another tool can be added later. |
| Localisation | Every UI string, validation message, email and push body has `en` and `te` keys; CI fails on missing keys. Numbers, ₹ amounts, order ids and dates use Western digits in both languages (DS). Indian grouping via `Intl.NumberFormat('en-IN')`. |
| Accessibility | DS rules: 48 dp touch targets, labels on all icon buttons, status never colour-only, focus ring, reduced motion, screen-reader sentence on JobCard. Automated: `@axe-core/playwright` on web, RNTL accessibility queries on mobile. Manual TalkBack pass per release. |
| Performance targets (proposed, D-24) | Android cold start to feed < 3 s on a 2 GB RAM Android 10 device on 4G; search p95 < 2 s at pilot scale; web LCP < 2.5 s on dashboard. |
| Security testing | pgTAP RLS suites, negative API tests, dependency audit, secret scan (gitleaks) in CI, OWASP ASVS L1 checklist before go-live. |
| Environments | `local` (Supabase local or a hosted dev project + fake providers) → `staging` (hosted Supabase, Razorpay test mode, real SMS to an allow-list only) → `prod` (needs explicit approval). **No migrations to remote/prod without approval.** |
| Hosting (proposal, requires cost approval) | Supabase in the Mumbai region (`ap-south-1`), Next.js on Vercel (`bom1`) or equivalent Node host, EAS Build for Android, Google Play internal testing track. The **development** project was created in `ap-northeast-1` (Tokyo); production should be created in `ap-south-1` (`HUMAN_ACTIONS_REQUIRED.md` H-30). Deployment config: `apps/portal/vercel.json`, `Docs/release/DEPLOYMENT.md`. |
| Backups | Supabase daily backups (PITR on prod plan, D-25); storage backup procedure; restore drill before go-live (PRD §15). Procedures and drill record: `Docs/release/BACKUP_AND_RESTORE.md`. |
