# Employer & Admin Platform — Repository Audit, Gap Analysis and Build Plan

Date: 2026-12-04 · Branch: `feat/employer-admin` · Input: *Samarth – Enterprise Employer & Admin Platform* master prompt.
Related: [ARCHITECTURE.md](ARCHITECTURE.md) · [DECISIONS_AND_ASSUMPTIONS.md](../Requirements/DECISIONS_AND_ASSUMPTIONS.md) (D-76 … D-92 added by this work) · [REQUIREMENTS_TRACEABILITY.md](../Requirements/REQUIREMENTS_TRACEABILITY.md).

This audit was done against the **working repository**, not the Phase 0 plan. Where they differ, the repository wins.

---

## 1. Existing functionality inventory

| Area | What exists (verified) | State |
|---|---|---|
| Monorepo | pnpm workspace: `apps/portal` (Next 16.5, React 19.3), `apps/employee` (Expo SDK 58), `packages/{shared,design-tokens,i18n,db-tests}` | Working |
| Database | 19 migrations; RLS on every `public` table, default-deny, column-level grants; state-machine triggers (jobs, applications, orders, payouts); append-only history/audit; `app.has_permission` requires aal2 + active admin | Working, 154 PGlite tests green |
| Employee app | S1–S8 complete: OTP sign-in, onboarding, profile/CV, discovery, saved jobs, report job (1 open per job, 10/day), apply (frozen snapshot, idempotent), My Applications, Home feed, Rewards, notifications + push | Working |
| Portal: host split | `proxy.ts` 404s admin paths on the app host and vice-versa, rewrites admin host into `/admin/*`, per-surface cookie names, surface header | Working + tested |
| Portal: auth | `requireEmployer` / `requireAdmin` (role + aal2 claim gates) | Gates only — **no login, register, MFA or reset forms** (placeholders) |
| Portal: employer | SideNav shell, Dashboard empty state, Candidate Database Coming Soon page, placeholder sections | Shell only |
| Portal: admin | SideNav by permission, placeholder sections; **Rewards payout/fraud review is functional** | 1 of 14 sections built |
| Payments | `PaymentProvider` interface; Fake provider (Razorpay-compatible HMAC); Razorpay **test-only** provider (signature checks; `createOrder` not implemented); env refuses non-`rzp_test_` keys | Adapter only; no checkout, webhook, fulfilment |
| Commerce schema | `packages` (seeded ₹399 / ₹199 / ₹1,499; candidate DB non-purchasable by CHECK), `orders`, `order_items` (+ guard), `payment_transactions`, `payment_events` (unique event id), `refunds`, `post_credits`, `credit_ledger` (append-only), order state machine | Tables only; no functions |
| Notifications | `notifications`, `notification_outbox` (dedupe), push dispatcher (`/api/v1/internal/run-jobs`, refuses to run on console provider); `apply_to_job` queues `employer_new_application` **email** rows that nothing sends yet | Push only |
| Shared domain | enums, job/application/order state machines (parity-tested with SQL), `priceOrder` (paise, GST half-up), zod schemas (company, job draft/publishable, checkout, status change), admin permission matrix (parity-tested), analytics catalog | Working |

## 2. Employer portal gap analysis

| Prompt § | Requirement | Exists | Gap |
|---|---|---|---|
| 3, 11 | Multi-user companies, 4 roles, invitations, deactivate/remove, ownership transfer, history | `company_members` (owner only, CHECK), one company per user | Roles, member status, invitations, permission matrix, job assignment, member history, all RPCs and UI |
| 4 | Registration (email, password, contact name, mobile), email + mobile verification, terms | Supabase email auth configured; role trigger | Forms, confirm route, mobile OTP (phone-change), employer profile record, terms consents |
| 4 | Company profile incl. legal name, description, city, registration info, logo | `companies` (most fields), logo bucket | `legal_name`, `description`, registration fields, onboarding UI, logo upload |
| 4 | Verification statuses + history | `verification_state` (4 values) | `under_review`, `info_requested`; submission RPC; history table; admin review |
| 5 | Dashboard KPIs, activity, funnel, expiring jobs, quick actions | — | `employer_dashboard()` RPC + page with all states |
| 6 | Job form, drafts, preview, publish, pause/close/renew/duplicate, edit rules | jobs table, draft RLS, D-16 locked fields (TS) | Missing job fields (`category`, responsibilities, qualifications, contact), RPCs (`employer_job_action`, `employer_update_job`, duplicate), SQL lock enforcement, UI |
| 7, 8 | Packages, credits, featured, tax, checkout, webhook, idempotent fulfilment, billing, receipts, refunds | schema + pricing lib + adapters | `create_order`, `fulfil_order`, credit redemption, featured purchase, webhook route, fake checkout simulator, Razorpay test `createOrder`, billing/receipt pages, refund request |
| 9 | ATS: list/filter, detail, CV signed URL, status pipeline, notes, interviews | snapshot + status trigger + history | **Built in E6 (D-110):** applicant list and filters, detail, status RPC with corrections, notes, interviews (schedule/reschedule/cancel), CV route + access log, UI. Separate feedback deferred |
| 10 | Analytics | `job_daily_stats`, `analytics_events` | `employer_analytics(from, to)` RPC + page |
| 12 | Candidate DB Coming Soon, backend-blocked | page + CHECK + trigger + no data path | Keep; add regression tests for new roles |
| 21 | Employer notifications | outbox rows for new application | Email dispatcher (console refuses), employer in-app inbox, event triggers |

## 3. Admin portal gap analysis

| Prompt § | Requirement | Exists | Gap |
|---|---|---|---|
| 13 | Roles: ~~Super, Operations, Finance, Support~~ → **one Admin role (D-109)** | `admin_role` = super_admin, operations, finance, analyst | Add `support`; support permissions; admin user management (invite, role change, deactivate) |
| 13 | MFA every login, separate session | aal2 gate + host cookies | Login + TOTP enrol/challenge UI; deactivated admins lose access (RLS already) |
| 14 | Executive dashboard + charts + date range | — | `admin_dashboard(from, to)` RPC, token-themed SVG charts |
| 15 | Employer directory, verification review, suspend/reactivate, details | read policies | RPCs + pages |
| 16 | Job moderation queue | `reports`, `moderation_actions`, limits enforced in `report_job` | Queue RPCs (review, dismiss, suspend/remove job, suspend employer, note, escalate), job moderation RPC |
| 17 | Packages/pricing, orders, payments, refunds (SoD), reconciliation, referral payouts | payouts done | Package admin RPC, order/payment views, refund workflow, reconciliation job |
| 18 | Candidate operations | `profiles.account_status`, data_requests | Search (logged), suspend/reactivate RPC, data request handling |
| 19 | Support cases | — (D-37 deferred) | `support_cases` + notes; assignment, escalation, resolution |
| 20 | Reports, CSV exports, audit log viewer | `exports`, `audit.audit_log` (no request id passthrough from portal) | Export route (permission + purpose + log), audit viewer RPC, request correlation id |

## 4. Database gap analysis (new objects only; nothing existing is duplicated)

| New / changed | Purpose |
|---|---|
| enum values: `verification_state` += `under_review`, `info_requested`; `admin_role` += `support` | §4, §13 |
| `employer_profiles` | contact name, mobile, mobile verified-at for each employer login |
| `company_members` (+`status`, `invited_by`, `deactivated_at`; roles widened) · `company_member_events` · `company_invitations` · `company_role_permissions` · `job_assignments` | team model + permission matrix (SQL authority) |
| `companies` += `legal_name`, `description`, `registration_type`, `registration_number`, verification timestamps · `company_verification_events` | profile + verification history |
| `jobs` += `category`-completing fields: `responsibilities`, `qualifications`, `contact_name`, `contact_phone`, `contact_email`, `salary_type` | §6 form |
| `application_notes`, `interviews` | ATS (E6, D-110; feedback deferred, notes cover it) |
| `refunds` (+ `approved_by`, `approved_at`, `review_note`, statuses `pending_approval`/`rejected`) | separation of duties |
| `support_cases`, `support_case_events` | §19 |
| Functions: employer onboarding/team, job lifecycle, `create_order`/`fulfil_order`/credits/featured, ATS, dashboards/analytics, admin moderation/finance/support/audit | all writes are SECURITY DEFINER RPCs with permission checks + `app.write_audit` |

## 5. Permission matrix

### 5.1 Company roles (SQL: `company_role_permissions`; TS: `packages/shared/src/company-permissions.ts`, parity-tested)

| Permission | Owner | HR Admin | Recruiter | Hiring Manager |
|---|:-:|:-:|:-:|:-:|
| `company.view` | ✓ | ✓ | ✓ | ✓ |
| `company.manage` (profile, verification submission) | ✓ | – | – | – |
| `team.view` | ✓ | ✓ | ✓ | ✓ |
| `team.manage` (invite, role, deactivate, remove) | ✓ | – | – | – |
| `jobs.create` | ✓ | ✓ | ✓ | – |
| `jobs.view_all` / `jobs.manage_all` | ✓ | ✓ | – | – |
| `jobs.manage_assigned` (created by or assigned to them) | ✓ | ✓ | ✓ | – |
| `jobs.publish` (redeem a posting credit) | ✓ | ✓ | ✓ | – |
| `applications.view_all` | ✓ | ✓ | – | – |
| `applications.view_assigned` (jobs they created / are assigned) | ✓ | ✓ | ✓ | ✓ |
| `applications.manage` (status, contact) | ✓ | ✓ | ✓ | – |
| `applications.correct` (backward/terminal correction) | ✓ | ✓ | – | – |
| `interviews.manage` | ✓ | ✓ | ✓ | – |
| `notes.write` / `feedback.write` | ✓ | ✓ | ✓ | ✓ |
| `billing.view` | ✓ | ✓ | – | – |
| `billing.purchase` (checkout, packages, featured) | ✓ | – | – | – |
| `analytics.view` (company-wide) | ✓ | ✓ | – | – |
| `activity.view` (company audit history) | ✓ | ✓ | – | – |

Ownership transfer is owner-only and never a permission that can be granted.

### 5.2 Admin roles (SQL `admin_role_permissions`; TS `permissions.ts`, parity-tested)

| Permission | Super | Operations | Finance | Support | Analyst (legacy) |
|---|:-:|:-:|:-:|:-:|:-:|
| dashboard.view, analytics.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| candidates.read / candidates.manage | ✓ | ✓ | – | read (lookup) | – |
| employers.read / employers.manage | ✓ | ✓ | read | read | – |
| jobs.read / jobs.moderate | ✓ | ✓ | read | read | – |
| applications.read / applications.intervene | ✓ | ✓ | – | – | – |
| reports.manage | ✓ | ✓ | – | – | – |
| payments.read | ✓ | ✓ | ✓ | – | – |
| refunds.request | ✓ | – | ✓ | ✓ | – |
| payments.refund (approve + initiate; never own request) | ✓ | – | ✓ | – | – |
| rewards.manage, packages.manage | ✓ | – | ✓ | – | – |
| taxonomy.manage, content.manage | ✓ | ✓ | – | – | – |
| support.read / support.manage | ✓ | ✓ (read) | ✓ (read) | ✓ | – |
| exports.aggregate / exports.personal_data | ✓/✓ | ✓/✓ | ✓/– | –/– | ✓/– |
| admins.manage | ✓ | – | – | – | – |
| audit.read | ✓ | ✓ | ✓ | – | – |
| data_requests.manage | ✓ | ✓ | – | – | – |

## 6. Screen inventory (portal)

**Employer (app host):** `/register` · `/auth/confirm` · `/login` · `/forgot-password` · `/reset-password` · `/verify-mobile` · `/onboarding` (company) · `/invite/[token]` · `/dashboard` · `/jobs` · `/jobs/new` · `/jobs/[id]` (detail, actions, assignment) · `/jobs/[id]/edit` · `/jobs/[id]/checkout` · `/checkout/[orderId]` (confirming / paid / failed + dev simulator) · `/applicants` · `/applications/[id]` (snapshot, CV, status, interviews, notes, feedback) · `/interviews` · `/analytics` · `/billing` · `/billing/packages` · `/billing/[orderId]` (receipt) · `/team` · `/company` (profile, verification) · `/activity` · `/notifications` · `/support` · `/candidate-database` (Coming Soon).

**Admin (admin host):** `/login` · `/mfa` · `/` (executive dashboard) · `/employers`, `/employers/[id]` · `/candidates`, `/candidates/[id]` · `/jobs`, `/jobs/[id]` · `/reports`, `/reports/[id]` · `/orders`, `/orders/[id]` · `/refunds` · `/packages` · `/rewards` (exists) · `/support`, `/support/[id]` · `/exports` · `/audit` · `/admins` · `/data-requests` · `/taxonomy` · `/content`.

## 7. API inventory

| Kind | Name | Caller → check |
|---|---|---|
| RPC (employer) | `employer_me`, `upsert_company_profile`, `submit_company_verification`, `company_team`, `invite_team_member`, `resend_invitation`, `revoke_invitation`, `invitation_preview`, `accept_company_invitation`, `set_member_role`, `set_member_active`, `remove_member`, `transfer_company_ownership`, `assign_job_member`, `employer_jobs`, `save_job_draft`, `employer_update_job`, `employer_job_action`, `duplicate_job`, `publish_with_credit`, `employer_dashboard`, `employer_applicants`, `employer_application`, `employer_interviews`, `employer_set_application_status`, `add_application_note`, `schedule_interview`, `reschedule_interview`, `cancel_interview`, `employer_cv_access`, `employer_billing`, `employer_analytics`, `company_activity`, `request_refund` | `app.has_company_permission` + RLS |
| RPC (service role only) | `create_order`, `record_payment_event`, `fulfil_order`, `fail_order`, `expire_stale_orders`, `mark_refund_result` | never granted to clients |
| RPC (admin) | `admin_dashboard`, `admin_employers`, `admin_employer`, `admin_set_company_verification`, `admin_set_company_status`, `admin_candidates`, `admin_set_account_status`, `admin_jobs`, `admin_moderate_job`, `admin_reports`, `admin_update_report`, `admin_upsert_package`, `admin_orders`, `admin_order`, `admin_refunds`, `admin_review_refund`, `admin_support_*`, `admin_audit_log`, `admin_users`, `admin_set_admin`, `admin_export` | `app.has_permission` (aal2) + audit |
| HTTP | `POST /api/v1/webhooks/payments` (Razorpay-format, HMAC, idempotent) · `POST /api/v1/files/cv` (signed URL, 60 s) · `GET /api/v1/admin/exports/[type]` (CSV) · `POST /api/v1/internal/run-jobs` (adds email + order expiry + reconciliation) · `/auth/confirm` | signature / session + RPC |

## 8. Requirements traceability

Each prompt section maps to a phase below; the phase report lists the tests that prove it. REQUIREMENTS_TRACEABILITY.md rows for EMPLOYER-001…021 and ADMIN-001…016 are updated when a phase lands (status changes only with test evidence).

| Prompt § | Phase |
|---|---|
| 3, 4, 11 | E1, E2 |
| 5 | E3 |
| 6 | E4 |
| 7, 8 | E5 |
| 9 | E6 |
| 10 | E7 |
| 12 | E1 (regression tests every phase) |
| 13 | A1 |
| 14 | A2 |
| 15, 18 | A3 |
| 16 | A4 |
| 17 | A5 |
| 19 | A6 |
| 20, 25 | A7 |
| 21, 22, 27 | every phase + F |

## 9. Development sequence

E1 → E2 → A1 → E4 → E5 → E6 → E3 → E7 → A3 → A4 → A5 → A2 → A6 → A7 → F.
A1 moves forward because every admin phase needs a working login and MFA. E3 (dashboard) and E7 (analytics) follow the data they summarise. Each phase is one commit with migration + RPCs + DB tests + portal pages + unit tests, then typecheck, lint and production build.

## 10. Outstanding decisions (need business approval)

See DECISIONS_AND_ASSUMPTIONS.md D-76 … D-92. Items that need an answer before go-live:

1. **Who may spend company money** (D-78): only the Owner can pay; HR Admin/Recruiter publish with prepaid credits.
2. **Bundle credit validity** (D-84): the seeded 180-day validity (D-31) is kept as a configurable value but is **not approved**; transfer between companies is not supported.
3. **Mobile verification** (D-77): recorded and shown, required before submitting for company verification, **not** a publishing gate. A mobile number already used by another Samarth account cannot be verified (Supabase phone uniqueness).
4. **Refund policy** (D-33 unchanged): mechanism only; user-facing terms from Legal.
5. **GST tax invoice** (D-07 unchanged): receipts only.
6. **Hosted dev database**: new migrations are **not pushed** to the hosted dev project without your approval, so browser E2E journeys that need real auth run only after `supabase db push`.
