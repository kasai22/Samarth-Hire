# Employee App — Audit, Gap Analysis and Roadmap

Date: 2026-12-03 · Input: "Samarth – Complete Employee Application" product brief (the brief) · Baseline commit `a1a8332`
Related: [ARCHITECTURE.md](ARCHITECTURE.md) · [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) · [DECISIONS_AND_ASSUMPTIONS.md](../Requirements/DECISIONS_AND_ASSUMPTIONS.md) · [REQUIREMENTS_TRACEABILITY.md](../Requirements/REQUIREMENTS_TRACEABILITY.md)

## 1. What was audited

| Source | Result |
|---|---|
| PID, BRD, PRD (PDF) | Extracted in Phase 0. Re-searched for referral, reward, gender, DOB and guest browsing (§4). |
| ARCHITECTURE, IMPLEMENTATION_PLAN, DECISIONS (D-01…D-64), TRACEABILITY | Read. Phase 0 and Phase 1.1–1.7 are done. No Phase 2 slice has started. |
| `apps/employee` | Expo SDK 58 shell: 4 tabs, AppBar, BottomNav, `Screen`, `Text`, `Icon`, `Button`, `Banner`, `EmptyState` and `LanguageSwitch`. Supabase client with an AES-GCM encrypted session (D-63). Light and dark themes. 19 Jest tests. |
| `supabase/migrations` (12 files) | Full MVP schema, RLS, storage policies, custom access token hook, dev SMS hook. **No RPCs yet** (`search_jobs`, `apply_to_job` and the others were planned for the slices). 72 PGlite tests. Linked to a hosted dev project. |
| `supabase/seed.sql` | Reference data only: Vizag city and localities, sectors and categories, vocabularies, packages. **Zero jobs, zero companies.** |
| `apps/portal` | Employer and admin shell, login, MFA and adapters. **No job posting, checkout, applicant management or admin queues yet.** |
| Design System | 43 CSS components and 49 icons. Mobile has 8 RN components; the rest still need RN versions (Stepper, OtpInput, TextField, Select, BottomSheet, FilterChip, JobCard, StatusBadge, ApplicationTimeline, FileUpload, ProgressBar, Tabs, Toast, Dialog, Skeleton, NotificationItem, ListItem, Checkbox, Radio, Switch, Tag, SearchField, Avatar, StatCard). |
| i18n | 121 keys. Telugu has 2 values. The rest are intentionally null pending a native reviewer (D-43). |
| Screenshots of the current app | **Not supplied.** The screen inventory is taken from the code: all four tabs are placeholders. |

Baseline: `pnpm test` is green (DB 72, portal 20, employee 19).

## 2. What already works

- Theme tokens (light and dark), Noto Sans and Noto Sans Telugu, BottomNav per D-61.
- Language switch: client-side only. It is not yet persisted to `profiles.preferred_language`.
- Supabase client with an encrypted session. Phone OTP works on the hosted dev project with fictional test numbers, and the dev SMS hook refuses real sends.
- Candidate role assignment on sign-up: the `handle_new_user` trigger creates `profiles` and `candidate_profiles` with the verified mobile.
- Schema and RLS for candidate profile, preferred categories, CV files and storage, saved jobs, applications with status history, the transition matrix, notifications, outbox, device tokens, consents, analytics events, rate limits and audit.
- The `public_jobs` view (active, unexpired, launch city, company active, no employer contact data).

**Placeholders:** Home, Find Jobs, My Applications and My Profile (all four tabs). There are no auth screens, no onboarding, no job screens and no notification screens.

## 3. Gap by brief section

| Brief § | Exists | Gap → work |
|---|---|---|
| 3 Onboarding (15 screens) | Language switch; phone auth on the backend | All screens. Splash (raster logo, D-48), welcome, phone, OTP, 9 profile steps, review, done. Per-step save and resume (`onboarding_step`). |
| 4 Completion gate | — | `app.is_profile_complete()` (configurable required fields in `app_settings`), a root redirect guard in Expo Router, and DB checks on apply, save and personalised RPCs. |
| 5 Home | Placeholder | `home_feed` RPC: recommended (transparent rule score), recent, near you, categories, featured. Profile strength. Rewards banner. |
| 6 Discovery | `public_jobs` view and indexes | `search_jobs` (FTS + filters + keyset sort), `get_public_job`, filter sheet, JobCard, job detail, share, report. |
| 7 Saved | Table and RLS | Saved list inside Find Jobs (segmented), toggle RPC. |
| 8 Apply | Table, transitions, history | `apply_to_job` RPC (gate, active check, idempotent duplicate, snapshot, consent row, outbox), confirm sheet. |
| 9 Rewards | **Nothing** (not in PRD/BRD/PID) | New: referral codes, attribution, eligibility, append-only reward ledger, payout requests, admin review (portal), fraud flags. **Needs approval (§4 C-1).** |
| 10 My Applications | Placeholder | Tabs (Active / Interviews / Closed), timeline, detail. |
| 11 Profile | Placeholder | Section editors reusing the onboarding step forms, CV manager, privacy, help, logout. |
| 12 Push | `device_tokens`, `notifications`, `notification_outbox` | `expo-notifications` (dev build + Firebase/FCM), token registration, inbox screen, deep-link routing. Outbox dispatcher in `apps/portal` `/api/v1/internal/run-jobs` (not built). |
| 13 Design | Tokens and 8 components | ~25 RN DS components (above). |
| 14 Security | RLS deny-by-default everywhere | New RPCs as `SECURITY DEFINER` with explicit checks. Reward and payout tables are write-only from the server. |
| 15 Analytics | `analytics_events` table | `track_event` RPC with an event allow-list. `user_ref` is a salted hash. |

### Schema delta (reuse first)

| Need | Reuse | Add |
|---|---|---|
| Personal | `candidate_profiles.full_name` | `gender`, `date_of_birth` — **only if C-2 is approved** |
| Location | `cities(state)`, `localities(pincode)`, `candidate_profiles.locality_id` | `cities.district`; `candidate_profiles.pincode` (optional override) |
| Education | `education_code` | `education_stream_code` (new taxonomy kind; "education category" read as stream/trade), `institution_name` |
| Preferences | `candidate_preferred_categories` | `preferred_role text`, `employment_type_codes text[]`, `preferred_locality_ids uuid[]` |
| Experience | `experience_code`, `experience_years`, `skill_codes` | `previous_job_title`, `previous_sector_id` |
| Salary/availability | `expected_salary_*`, `salary_period`, `availability_code`, `available_from`, `shift_codes` | — |
| Onboarding progress | `completed_at` | `onboarding_step text` |
| Referral (C-1) | `app_settings`, `audit.audit_log`, `notifications` | `referral_codes`, `referral_attributions`, `reward_ledger` (append-only), `payout_requests`, `referral_flags` |

## 4. Conflicts with the PRD, earlier decisions and security model

| # | Conflict | Proposed resolution | Needs your approval? |
|---|---|---|---|
| C-1 | **Samarth Rewards is new scope with a financial obligation.** No source document mentions it. The eligibility trigger (OTP + completed profile) can be farmed with cheap SIM cards at ₹20 per account. Payout needs financial details (UPI/bank). | Build with safeguards: rules in `app_settings`; reward value accrues only server-side; a ₹100 block unlocks after a holding period (7 days, configurable); per-referrer monthly cap; automatic flags (burst sign-ups, shared PIN/locality clusters, referee inactive); admin approval of every payout; **UPI ID only**, collected at payout-request time and visible only to the finance role; no automatic transfers. Programme terms (T&C) and the budget cap come from Business/Legal. | **Yes** |
| C-2 | **Gender and DOB.** PRD §7.1 product decision: "do not require gender or full date of birth"; DOB "not collected by default". D-08: neither is collected. The brief asks for both as optional. | Recommended: do not collect. If an age floor is needed, ask for an "I am 18 or older" confirmation instead of a DOB. | **Yes** |
| C-3 | **Mandatory gate vs guest browsing.** PRD EMP-002 (guest browsing, Should) and EMP-008 (completion "non-blocking"); ARCHITECTURE puts auth at the moment of applying. The brief requires a complete profile before the marketplace. | Brief wins (product owner instruction). Record as D-65. Remove `anon` select on `public_jobs`; search RPCs require a complete profile. Update EMP-002/008 in TRACEABILITY. | Taken as decided by the brief |
| C-4 | **15 onboarding screens vs the DS 3-step Stepper (D-29).** | Brief wins. One step per screen, using the DS Stepper (compact) as a progress indicator ("Step 4 of 10" across the profile steps). | Taken as decided |
| C-5 | **No real jobs exist.** Employer posting and payment (old S5–S7) are not built, so "jobs from Supabase" has no producer. | Recommended: a separate **dev-only** seed (`supabase/seed.dev-jobs.sql`) of clearly synthetic companies and jobs, never loaded in production. Build the employer posting slice after the employee slices. | **Yes** (ordering) |
| C-6 | **Telugu copy.** The DS and D-43 say Telugu comes from a native reviewer, not machine translation. The brief wants Telugu per slice. | Recommended: I draft Telugu for every key, tracked in a review list. A native reviewer signs it off before release (go-live gate unchanged). | **Yes** |
| C-7 | **Referral link capture across a Play Store install** needs the Play Install Referrer API (third-party native module) and a public web domain for the link. Neither exists. | MVP: a link to `samarth://r/{code}` (opens the app if installed, otherwise falls back to manual entry) plus the code pre-filled in the share text. Install-referrer capture comes later, once a domain is chosen. | Noted |
| C-8 | **Push** needs a Firebase project, EAS credentials and the portal outbox dispatcher. | Build the in-app inbox and outbox writes first (testable without FCM). Device push is enabled once you provide Firebase (D-23). | External dependency |
| C-9 | **Admin payout review** requires admin console work (old S9 not started). | Add only a payout queue page in `apps/portal` admin (finance permission, audited). | Part of C-1 |
| C-11 | **Logo.** The product owner confirmed the lockup (green/yellow "S" mark, "Samarth", "Work. Opportunity. Progress.") as the app's brand. It matches `Design System/assets/Logos/samarth-logo-lockup.png` (cream background). The transparent version shared in chat shows colour fringing around the mark, and the current `splash-icon.png` is a blank placeholder. | Splash and welcome use the existing cream lockup, which suits the cream canvas. The adaptive app icon needs a clean **mark-only** file (SVG or a 1024 px PNG with transparency) placed in `Design System/assets/Logos/` (D-48). | File needed from Design |
| C-10 | **Remote database.** ARCHITECTURE: no migrations to remote without approval. Device E2E needs the hosted dev project. | PGlite tests per slice. Push to the **hosted dev** project only after a `db push --dry-run` you approve, at the end of S1. | At end of S1 |

**Resolved 2026-12-03:** C-1 → D-67 (build with safeguards) · C-2 → D-68 (no gender/DOB; 18+ confirmation) · C-3 → D-65 · C-4 → D-66 · C-5 → D-69 (dev-only seed) · C-6 → D-70 (machine translation for now) · C-11 → D-71.

## 5. Roadmap

Each slice: real UI, persistence, loading/empty/error states, en+te keys, unit + DB (security) tests, Maestro E2E flow, TRACEABILITY update, separate commit.

| Slice | Contents | Depends on |
|---|---|---|
| S1 Auth & onboarding | DS RN components (TextField, OtpInput, Stepper, Radio/ChoiceCard, Checkbox, Select sheet, FileUpload, ProgressBar). Splash, welcome, language (persisted), phone, OTP. Profile steps with per-step save and resume. CV step (private storage). Referral code step (per C-1). Review, done. Migration for new profile columns, `is_profile_complete`, root gate. | C-1, C-2 |
| S2 Profile management | Profile tab, section editors (reuse step forms), CV manager, language, privacy, help, logout, account deletion request. | S1 |
| S3 Home | `home_feed` RPC with rule-based scoring (category, locality, education, experience, skills), sections, rewards banner. | S4 RPCs, C-5 seed |
| S4 Discovery | `search_jobs`, filters sheet, sort, JobCard, Skeleton. | C-5 |
| S5 Details & saved | `get_public_job`, detail, save/unsave, saved list, share, report. | S4 |
| S6 Applications | `apply_to_job`, confirm sheet + consent, My Applications, timeline, status-change notifications (outbox + inbox). | S5 |
| S7 Rewards | Codes, attribution, eligibility trigger on profile completion, ledger, dashboard, share (WhatsApp/native), payout request, admin payout queue, fraud flags. | S1, C-1 |
| S8 Push | expo-notifications, token registration, inbox, deep links, portal outbox dispatcher (Expo Push API). | Firebase (C-8) |
| S9 L10n, a11y, polish | Telugu review list, TalkBack pass, large text, offline banner. | all |
| S10 Release readiness | §17 journey on the hosted dev project with synthetic accounts, negative tests (duplicate apply, invalid referral, repeat payout request, cross-user access). | all |

S3 is built after S4 and S5, because Home reuses the search RPC and JobCard. The brief's numbering is kept for traceability.
