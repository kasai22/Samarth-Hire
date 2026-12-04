# Samarth MVP — Requirements Traceability Matrix

Status: Phase 0 baseline. Every PRD requirement maps to a surface, screen(s), backend function(s), test(s) and delivery slice. The **Status** column is updated per slice; a requirement is "Done" only with test evidence (master prompt §10).
Canonical IDs = PRD (D-03). Screens = §1. Slices S1–S10 = IMPLEMENTATION_PLAN Phase 2 order.

**Test key:** `U` unit (Vitest / jest-expo) · `DB` pgTAP (RLS, triggers, RPC) · `API` integration against local Supabase · `E2E-W` Playwright · `E2E-M` Maestro · `A11Y` axe/RNTL · `M` manual/UAT.

---

## 1. Screen inventory

### 1.1 Employee Android app (`apps/employee`)
| ID | Screen / route | DS components | Key states | PRD refs |
|---|---|---|---|---|
| E-01 | Language select `(onboarding)/language` | LanguageSwitch, Button lg, logo | first launch / returning (skipped) | EMP-001 |
| E-02 | Jobs feed `(tabs)/jobs` | AppBar brand, SearchField filled, FilterChip scroll row, JobCard (default/featured/applied), Skeleton, EmptyState, Banner neutral (offline), BottomNav | loading / loaded / empty / filtered-zero / offline / error | EMP-002, 009, 010 |
| E-03 | Filters & sort sheet (S4: bottom sheet on Find Jobs) | BottomSheet, FilterChip, Select (searchable locality sheet), Radio (sort), Button "Show N jobs" | applied / reset | EMP-010 |
| E-04 | Job detail `/job/[id]` (S5; Apply built in S6) | AppBar standard (share, more), Tag, Avatar company + verified, Link "Report this job", sticky bar (IconButton Save + Button Apply now) or StatusBadge + "View application" | active / expired / paused / removed (neutral unavailable) / already applied | EMP-011, 012, 013, 018 |
| E-05 | Mobile number `auth/phone` | TextField (+91 prefix, numeric), Button lg, Link (terms/privacy) | idle / invalid / sending / throttled | EMP-003, 004 |
| E-06 | OTP verify `auth/otp` | OtpInput, countdown, Ghost "Resend OTP", Link "Change number" | sent / invalid / expired / throttled / verifying | EMP-003, 004 |
| E-07 | Profile setup `profile/setup/[1-3]` | Stepper compact, TextField, Select/BottomSheet, Radio ChoiceCard, Checkbox, Tag removable, FileUpload, sharing notice Banner info | draft / incomplete / complete / validation error | EMP-005, 006, 007, 020 |
| E-08 | Apply confirm (Dialog / BottomSheet on job detail) | BottomSheet "What the employer will see", Button lg loading, Toast "Application sent · View" | ready / missing fields (→ E-07) / submitting / duplicate (→ existing) / job closed / error | EMP-012, 013 |
| E-09 | My applications `(tabs)/applications` | Tabs fill (Active / Closed), JobCard + StatusBadge, EmptyState, `sm-counter` on BottomNav | empty / list / unread update | EMP-014, 015 |
| E-10 | Application detail `application/[id]` (S6) | JobCard summary, ApplicationTimeline, Banner info (notifications off), submitted-data summary | current state / job closed / ended (Not selected) | EMP-015, 016 |
| E-11 | Saved jobs (S5: "Saved" segment in Find Jobs, D-61) | JobCard, EmptyState | empty / list / saved job expired | EMP-018 |
| E-12 | Notifications `(manage)/notifications` (S8) + bell with unread badge in every tab's app bar | NotificationItem (icon, title, body, time, unread dot; Today / Earlier), Mark all as read, permission Banner, EmptyState | loading / error with retry / empty / unread / read | EMP-016, 017 |
| E-13 | Profile `(tabs)/profile` | Avatar initials, ProgressBar "Profile strength" + next action, ListItem rows, Sign out danger row | complete / incomplete | EMP-008, 020, 021 |
| E-14 | Edit profile section `/edit/[section]` (S2: onboarding form in edit mode) | AppBar contextual, form controls | saved / unsaved (confirm leave) / error | EMP-005, 006, 020 |
| E-15 | CV management `/cv` (S2: onboarding CV step in edit mode) | FileUpload (idle/uploading/uploaded/error), ProgressBar, Dialog destructive (delete) | none / uploading / uploaded / error / retry | EMP-007 |
| E-16 | Settings: language (My Profile), notifications `(manage)/notification-settings` (S8), privacy `/privacy` | LanguageSwitch, Switch rows (application updates, job alerts, rewards, account) + permission request / open phone settings Banner, ListItem | saved / permission undetermined / denied / unavailable | EMP-001, 016, 020 |
| E-17 | Report job (S5: bottom sheet on job detail) | BottomSheet, Radio (reasons), Textarea counter, Button danger | submitted / validation error / already reported | EMP-019 |
| E-18 | Help & policies `/help` (S2) | ListItem, Link (external docs) | — | EMP-020, PID support |
| E-19 | Delete account `/account` (S2; sign out stays on My Profile, change number via support) | ListItem (change number, request deletion, sign out), Dialog destructive | deletion requested | EMP-020, 021 |
| E-20 | Home dashboard `(tabs)/index` (S3) | AppBar brand, SearchField, ProgressBar (profile strength), stat tiles (Saved jobs, Jobs open now), JobCard rows (Apply-first, D-72) with match reasons, category chips with counts, Samarth Rewards banner | loading / ready / empty per section / error with retry | brief §5, EMP-009 |
| E-21 | Samarth Rewards `(manage)/rewards` (S7) + referral link `r/[code]` | AppBar contextual, hero card, referral code with WhatsApp and Share buttons, ProgressBar (eligible referrals in the current block), stat tiles (pending, unlocked, in review, paid; shared, joined, completed, eligible), reward and payout history, rules, BottomSheet payout request (UPI field, confirm checkbox) | loading / error with retry / no history / payout below minimum (disabled) / payout open (banner) / payout sent | brief §9, EMP-023 |

### 1.2 Employer web (`apps/portal` `(auth)` + `(employer)`, app host)
| ID | Screen / route | DS components | Key states | PRD refs |
|---|---|---|---|---|
| R-01 | Register `/register` | TextField, password suffix toggle, Checkbox (terms), Button | validation / submitting / email taken (non-enumerating copy) | EMPLOYER-001 |
| R-02 | Verify email `/verify-email` | EmptyState-style panel, Button "Resend email" | sent / verified / link expired | EMPLOYER-002 |
| R-03 | Sign in `/login` | TextField, Button, Link forgot | error / unverified / suspended | EMPLOYER-003 |
| R-04 | Forgot / reset password | TextField, Banner success | sent (generic) / reset ok / link expired | EMPLOYER-003 |
| R-05 | Company profile `/company` (onboarding + edit) | form at `form-max`, Select (sector, locality), FileUpload (logo, optional) | incomplete / complete / saved / error | EMPLOYER-004, 005 |
| R-06 | Dashboard `/dashboard` | SideNav, StatCard row, DataTable (jobs expiring), Button "Post a job", ComingSoonCard teaser, Banner (unverified/suspended/payment pending) | new employer / active / empty | EMPLOYER-020, 017 |
| R-07 | Manage jobs `/jobs` | Tabs with counts (Draft, Awaiting payment, Live, Paused, Expired/Closed, Removed), DataTable (status badge, views, applications, expiry), Menu row actions, Pagination | per-status / empty | EMPLOYER-012 |
| R-08 | Post a job — Job details `/jobs/new` step 1 | Stepper (5), TextField, Select, Textarea, Radio ChoiceCard (salary type), Checkbox ("doesn't ask candidates for money") | draft autosave / errors | EMPLOYER-006, 007, 008 |
| R-09 | Post a job — Requirements step 2 | Select, Checkbox lists, Tag | as above | EMPLOYER-007, 008 |
| R-10 | Post a job — Package step 3 | PackageCard radiogroup (Standard pre-selected), Featured add-on Checkbox, bundle credit option, total with GST | selected / unavailable / credit available | EMPLOYER-009 |
| R-11 | Post a job — Review & pay step 4 | job preview (candidate view), order summary (subtotal, GST, total), Button "Pay ₹…" (loading) → gateway | initiated / gateway closed / error | EMPLOYER-010 |
| R-12 | Payment result step 5 `/jobs/[id]/payment/[orderId]` | Banner warning + ProgressBar indeterminate ("Confirming your payment"), Banner success + job link, Banner danger ("No money was taken. Your draft is saved.") + Retry | confirming / paid / failed / pending > 10 s reassurance | EMPLOYER-010, 011 |
| R-13 | Job detail (employer) `/jobs/[id]` | Breadcrumb, StatusBadge, expiry, actions (Edit, Pause/Resume, Close, Renew, Make featured), Dialog confirms | per lifecycle state | EMPLOYER-012, 013 |
| R-14 | Edit job `/jobs/[id]/edit` | form with locked fields + explanation | draft (all) / live with applicants (restricted) | EMPLOYER-013 |
| R-15 | Applicants `/jobs/[id]/applicants` | Breadcrumb, Tabs by stage with counts, SearchField, DataTable (candidate cell, StatusBadge sm, applied date, CV yes/no, Menu with allowed transitions), Pagination | no applicants / list / filtered-empty | EMPLOYER-014, 016 |
| R-16 | Applicant detail `/applications/[id]` | profile snapshot, Tag skills, CV view/download (or "CV not provided"), status Menu/Dialog (interview fields), ApplicationTimeline, call link, Report applicant | CV / no CV / permission error | EMPLOYER-015, 016, 021 |
| R-17 | Billing `/billing` | DataTable (order no., package, amount, status, linked job), credits balance StatCard | empty / list | EMPLOYER-019 |
| R-18 | Receipt `/billing/[orderId]/receipt` | print layout | paid / refunded | EMPLOYER-019 |
| R-19 | Candidate Database `/candidate-database` | ComingSoonCard only | Coming Soon | EMPLOYER-017 |
| R-20 | Account `/account` | password change, email preferences Switches, LanguageSwitch, Sign out, deletion request | saved / error | EMPLOYER-003, 018 |
| R-21 | Support & report `/support` | contact details, report form (Radio reasons, Textarea) | submitted | EMPLOYER-021 |

### 1.3 Admin web (`apps/portal` `(admin)`, admin host)
| ID | Screen | DS components | Key states | PRD refs |
|---|---|---|---|---|
| A-01 | Admin sign-in + MFA enrol/challenge | TextField, OtpInput (TOTP), Banner | authenticated / denied / enrol | ADMIN-001 |
| A-02 | Overview dashboard | StatCard row, date/sector/category/status filters, charts (token palette), DataTable | loaded / no data / error | ADMIN-003, 012 |
| A-03 / A-04 | Candidates list / detail | DataTable, SearchField, StatusBadge, Dialog destructive with reason, applications list | active / suspended / deletion requested | ADMIN-004 |
| A-05 / A-06 | Employers list / detail | DataTable, verification state, suspend/reactivate dialog, jobs and orders tabs, audit history | active / suspended / verified | ADMIN-005 |
| A-07 / A-08 | Jobs list / detail | DataTable filters (sector, category, status, employer, date), Hide/Restore/Remove dialogs, status history | active / paused / expired / hidden / removed | ADMIN-006 |
| A-09 / A-10 | Reports queue / detail | DataTable oldest first, Banner (reporter reason), assign, resolve/dismiss/escalate with notes, linked moderation actions | open / investigating / resolved / dismissed / escalated | ADMIN-007 |
| A-11 / A-12 | Orders & payments list (+ Exceptions tab) / detail | DataTable, StatusBadge, transactions and webhook events, Refund dialog (finance) | paid / failed / pending / refunded / exception | ADMIN-008, 009 |
| A-13 | Analytics & reports | filters, charts, tables, Export (purpose + confirm Dialog + Toast "export logged") | loaded / empty / export requested | ADMIN-012 |
| A-14 | Taxonomy | Tabs (Sectors, Categories, Localities, Options), DataTable reorder, activate/deactivate, en/te labels | valid / validation error | ADMIN-010 |
| A-15 | Packages & pricing | DataTable, form (price, tax mode, validity, featured days, credits, active), change confirmation | active / inactive / validation error | ADMIN-011 |
| A-16 | Content controls | report reasons, prohibited-content reasons, policy links, support contacts | saved | ADMIN-014 |
| A-17 | Admin users & roles | invite (super admin), role change, deactivate | active / inactive / invited | ADMIN-002 |
| A-18 | Audit log | DataTable filters (actor, action, target, date) | — | ADMIN-013 |
| A-19 | Data requests | DataTable, handle dialog | open / completed | ADMIN-004 |
| A-20 | Samarth Rewards `/rewards` (finance, super admin) | Banner (manual payment notice), DataTable payout queue with Approve / Reject (note) / Mark paid (reference), held referrals with Clear / Reject (note), recent decisions | requested / approved / paid / rejected; flags open | ADMIN-016 |

---

## 2. PRD functional requirements

### 2.1 Employee Android (EMP)
| PRD ID | Pri | Requirement (short) | Cross-ref | Screens | Backend / domain | Tests | Slice | Status |
|---|---|---|---|---|---|---|---|---|
| EMP-001 | Must | English/Telugu, remembered | PID EMP-02, BR-012, PLT-02 | E-01, E-16 | `profiles.preferred_language`; local persistence before sign-in; `packages/i18n` | U i18n-key-parity; E2E-M lang_switch_persists; M Telugu review | S1, S10 | Built (S1): language screen + switch persisted locally and to `profiles.preferred_language`; full machine-translated Telugu pending native review (D-70). Evidence: app-shell `switching language…`, i18n parity |
| EMP-002 | Should | Guest browsing; auth required to apply | BRL-04 | E-02, E-04 | anon RLS on `public_jobs`; `search_jobs`, `get_public_job` | DB anon_can_read_only_active_jobs; DB anon_cannot_apply; E2E-M guest_browse_then_apply_prompts_otp | S3 | Superseded by D-65: no guest browsing; `public_jobs` gated by `app.can_browse_jobs()`. Evidence: rls.test anon list, onboarding.test gate |
| EMP-003 | Must | Mobile OTP login | PID EMP-01, US-EMP-01 | E-05, E-06 | Supabase phone auth; SMS hook; profile role trigger | API sms_hook_signature_required; DB phone_user_gets_candidate_role; E2E-M otp_login_test_number | S1 | Built (S1): Welcome → Language → Mobile → OTP screens on Supabase phone auth. Evidence: app-shell `Get Started → … OTP` |
| EMP-004 | Must | OTP expiry, resend cooldown, attempt limits, throttling | PRD §20 | E-05, E-06 | Supabase OTP expiry/rate limits; hook `rate_limits`; UI countdown | API otp_resend_cooldown; API otp_send_limit_per_hour; U otp_input_states; M expired/throttled copy | S1 | Built (S1): 30 s resend countdown, wrong/expired copy, rate-limit errors mapped; server limits unchanged. Evidence: app-shell OTP journey; auth:check |
| EMP-005 | Must | Structured profile (name, mobile, locality, education, category, experience, availability) | BR-004, BRL-03, US-EMP-02 | E-07, E-14 | `candidate_profiles` + checks; zod `candidateProfileSchema` | U profile_schema_required_fields; DB profile_rls_own_only; E2E-M create_profile_without_cv | S1, S2 | Built (S1, onboarding): 15-screen flow (D-66), saved per step, resume, required fields enforced server-side (`app.profile_missing_fields`, `complete_onboarding`). Section editors in S2. Evidence: onboarding.test, app-shell onboarding walkthrough/resume |
| EMP-006 | Should | Optional skills, salary, shifts, photo, CV | D-10 (photo deferred) | E-07, E-14 | columns per ARCHITECTURE §5.3 | U optional_fields_not_required | S1, S2 | Built in onboarding (S1): salary, shifts, employment types, preferred localities, previous job; photo deferred (D-10) |
| EMP-007 | Should (built — D-04) | CV upload with type/size guidance and progress | PID EMP-04 | E-07, E-15 | private bucket `candidate-files`; storage RLS; MIME/size trigger; `candidate_files` | DB storage_cv_owner_only; DB cv_rejects_bad_mime_size; U file_validation; E2E-M cv_upload_replace_delete | S1, S2 | Built in onboarding (S1): pick/validate/upload with progress, view (60 s signed URL), replace, remove; `activate_cv` RPC; applied CVs cannot be deleted. Evidence: onboarding.test CV cases. Profile CV manager in S2 |
| EMP-008 | Should | Missing fields + completion indicator, non-blocking | DS ProgressBar | E-13, E-07 | `completion_percent` computed; next-best-action from shared lib | U completion_calculation; E2E-M incomplete_profile_can_browse | S1, S2 | Changed by D-65: completion is a blocking gate (`my_profile_status`, Stack.Protected + DB). Evidence: app-shell gate tests, onboarding.test |
| EMP-009 | Must | Feed of active Vizag jobs with role, employer, locality, salary, posted date | BR-005, BRL-01, PID EMP-06 | E-02 | `public_jobs` view; `search_jobs` relevance; featured first | DB feed_excludes_expired_paused_removed_other_city; U jobcard_salary_not_disclosed; E2E-M feed_loads_paginates | S4 | Built (S4): Find Jobs list from `search_jobs` (public_jobs only: active, unexpired, launch city, gated by D-65), featured first then newest; JobCard with role, employer, area, pay, posted date. Pages by limit/offset (≤30 per page, pilot scale) instead of keyset. Evidence: discovery.test `search_jobs`, app-shell `Find Jobs…` |
| EMP-010 | Must | Keyword search + filters (category, sector, locality, salary, experience, job type, shift) | PID EMP-07, US-EMP-03 | E-02, E-03 | `search_jobs` params; `get_filter_facets`; indexes | DB search_filters_combine; DB search_uses_indexes (EXPLAIN); E2E-M filter_zero_results_reset | S4 | Built (S4): word-prefix search on title/description/company; filters: type of work, area, minimum monthly pay (day/week normalised), experience, job type, shift, posted within; sort relevant/newest/highest pay; sheet shows "Show N jobs". Sector filter supported by the RPC, not shown in the sheet. Evidence: discovery.test, app-shell filter test |
| EMP-011 | Must | Full job detail | PID EMP-08 | E-04 | `get_public_job`; unavailable-state handling | U job_detail_view_model; E2E-M job_detail_expired_state | S5 | Built (S5): `get_public_job` detail with no-fees safety note; unlisted jobs return only "unavailable". Evidence: discovery.test `get_public_job`, app-shell unavailable test |
| EMP-012 | Must | Apply with current profile + optional CV | BR-006, BRL-03/04, US-EMP-04 | E-02, E-04, E-08 | `apply_to_job` RPC (snapshot, CV ref, history, consent, outbox, audit) | DB apply_requires_required_fields; DB apply_blocked_when_job_not_active; E2E-M apply_happy_path | S6 | Built (S6): Apply Now is the primary action on every JobCard and on job detail (D-72); confirm sheet lists what the employer will see; server re-checks gate, job open (status, expiry, last date to apply in IST), rate limit 30/day. Evidence: db apply.test (11); app-shell "Apply and My Applications (S6)" |
| EMP-013 | Must | Prevent duplicate application | PID BR-04, PRD §19 | E-04, E-08 | `UNIQUE(job_id,candidate_id)` + idempotency key returns existing | DB duplicate_apply_returns_existing; API double_tap_same_key; E2E-M already_applied_state | S6 | Built (S6): key made when the sheet opens; same key → same application, same job → existing ("You've already applied"); cards show Applied. Evidence: db apply.test; app-shell duplicate test |
| EMP-014 | Must | Application history list | PID EMP-10 | E-09 | `my_applications` RPC (own rows + job summary) | DB candidate_sees_only_own_applications; E2E-M my_applications_lists | S6 | Built (S6): My Applications tab with Active / Closed. Evidence: db apply.test my_applications; app-shell My Applications test |
| EMP-015 | Must | See six status transitions | US-EMP-05 | E-09, E-10 | `application_status_history`; `my_application` timeline | U timeline_skips_unvisited_steps; U rejected_label_not_selected; E2E-M status_reflects_employer_change | S6, S8 | Partly built (S6): StatusBadge for all six statuses (rejected reads "Not selected"), timeline of actual history only, interview details. Employer status changes arrive with the employer slice; push in S8 |
| EMP-016 | Must | Push for status changes / account events, subject to permission | PLT-03, brief §12 | E-10, E-12, E-16 | triggers → `notifications` + `notification_outbox` (dedupe keys, preference check); `register_push_token` / `unregister_push_token`; portal run-jobs dispatcher → Expo Push (D-75) | DB notifications.test (10); portal push-dispatch (7); app-shell "Notifications (S8)" (10); U notification-link, groupByDay | S8 | Built (S8): all brief §12 events; text rendered server-side in the candidate's language; data = notification id + link only; tap opens the application / Rewards / Find Jobs. Device delivery needs Firebase + a scheduler (C-8, D-75) |
| EMP-017 | Should | In-app notification history | DS NotificationItem, brief §12 | E-12 | `notifications` table (RLS own rows; `read_at` update) | DB inbox access test; app-shell list / open / mark all read | S8 | Built (S8): newest 100, Today / Earlier, unread badge on the bell, mark one or all read |
| EMP-018 | Should | Save/bookmark job | DS BottomNav Saved | E-04, E-11 | `saved_jobs`; `toggle_saved_job` | DB saved_jobs_own_only; E2E-M save_unsave | S5 | Built (S5): Saved segment inside Find Jobs (no fifth tab, D-61); `set_job_saved` (live jobs only, cap 200, direct inserts revoked), `my_saved_jobs` keeps closed jobs as "no longer available". Evidence: discovery.test saved, app-shell save test |
| EMP-019 | Must | Report job (suspicious, misleading, duplicate, inappropriate) | BR-013, PID EMP-11 | E-17 | `submit_report` (dedupe, rate limit), reasons taxonomy | DB report_dedupe_and_rate_limit; E2E-M report_job | S5 | Built (S5): `report_job` (taxonomy reasons, "other" needs details, one open report per person/job, 10/day, audited) + report sheet. Admin review queue UI is portal scope. Evidence: discovery.test report_job, app-shell report test |
| EMP-020 | Must | Review/update profile; account/help; privacy explanation | BR-015, PRD §20 | E-13, E-14, E-16, E-18, E-19 | profile RLS; `request_account_deletion`; sharing notice + consent record | E2E-M edit_profile; DB deletion_request_creates_record; M privacy copy review | S2 | Built (S2): My Profile with strength + next step, six section editors (shared onboarding forms, edit mode), CV manager, language, Privacy (`/privacy`), Help (`/help`, support.contact), Delete account → `request_account_deletion` (admin queue, account stays active, D-45). Evidence: db-tests profile.test (5), app-shell `My Profile (S2)` (5), strength.test (3). Privacy copy needs legal review (M) |
| EMP-021 | Must | Logout, invalidate local session | — | E-13, E-19 | `signOut({scope:'local'})` + device token disable | U logout_clears_secure_store; E2E-M logout_returns_guest | S1 | Planned |
| EMP-022 | Must | Personalised Home dashboard (brief §5): greeting, name, location, search, profile completion, recommended, recent, near you, popular categories, featured, saved shortcut, rewards banner | brief §5 | E-20 | `home_feed` RPC (gated, definer): transparent rule-based recommendations with reasons (category, area, education, experience, skills, job type, shift; weights in `app_settings`, D-73) | DB home.test (5); app-shell "Home dashboard (S3)" (7); U home helpers | S3 | Built (S3): every section has loading / empty / ready / error states; search, categories, "See all" and Saved hand off to Find Jobs. Rewards banner invites on WhatsApp and opens the Rewards dashboard (EMP-023) |
| EMP-023 | Must | Samarth Rewards (brief §9): unique code and link, WhatsApp / native share, progress to the next ₹100, counts, pending / unlocked / in review / paid balances, reward and payout history, payout request | brief §9, D-67, D-74 | E-21, E-07 | `referral_codes`, `referral_attributions`, append-only `reward_ledger`, `payout_requests`, `referral_flags`; trigger on profile completion; `my_rewards`, `record_referral_share`, `request_payout`; hourly unlock job | DB rewards.test (9); app-shell "Samarth Rewards (S7)" (7) | S7 | Built (S7): amounts and thresholds from `app_settings`, all crediting in SQL; burst / PIN cluster / monthly cap hold referrals for review; 7-day hold before unlock; one open payout request; "Paid" only after finance marks it paid. Referral link pre-fills onboarding (C-7). Numbers need Business/Finance confirmation (D-74) |

### 2.2 Employer web (EMPLOYER)
| PRD ID | Pri | Requirement (short) | Cross-ref | Screens | Backend / domain | Tests | Slice | Status |
|---|---|---|---|---|---|---|---|---|
| EMPLOYER-001 | Must | Register with company email + password | PID EMR-01, US-ER-01 | R-01 | Supabase email auth; role trigger → employer | DB email_user_gets_employer_role; DB client_cannot_set_admin_role; E2E-W register | S1 | Planned |
| EMPLOYER-002 | Must | Verify email before paid publishing | D-05 | R-02, R-03 | confirm-before-sign-in + checkout re-check | API checkout_rejects_unverified; E2E-W verify_via_mailpit | S1 | Planned |
| EMPLOYER-003 | Must | Sign in, reset, change password | US-ER-01 | R-03, R-04, R-20 | Supabase; non-enumerating copy | E2E-W reset_password; E2E-W reset_unknown_email_same_response | S1 | Planned |
| EMPLOYER-004 | Must | Company profile (name, sector, address/locality, contact person, email, phone) | PID EMR-02, BRL-05 | R-05 | `companies` + `company_members`; Vizag-only locality (D-51) | U company_schema; DB company_rls_owner_only; DB company_locality_must_be_launch_city | S5 | Planned |
| EMPLOYER-005 | Must | View/edit company profile; critical edits audited | — | R-05 | audit trigger on name/sector/address | DB company_identity_edit_audited | S5 | Planned |
| EMPLOYER-006 | Must | Create/save draft before checkout | US-ER-02 | R-08–R-10 | `jobs` insert/update while draft (RLS) | DB draft_not_visible_to_candidates; E2E-W draft_autosave_resume | S5 | Planned |
| EMPLOYER-007 | Must | Capture all job fields | PRD §8.1, PID App. A | R-08, R-09 | `jobs` columns; taxonomy FKs | U job_schema_fields_complete | S5 | Planned |
| EMPLOYER-008 | Must | Field-level validation before checkout | — | R-08–R-11 | zod `jobPublishReadySchema` + SQL `app.job_is_publishable()` | U job_validation_messages; API checkout_rejects_incomplete_job | S5 | Planned |
| EMPLOYER-009 | Must | Choose standard / bundle / add-on with price + validity | BRL-09, PID EMR-04 | R-10 | `packages` (configurable); server pricing; tax calc | U pricing_tax_calc; DB candidate_db_package_not_purchasable; E2E-W package_selection_total | S6 | Planned |
| EMPLOYER-010 | Must | Pay via gateway; see confirmation/failure | PID EMR-05, US-ER-03 | R-11, R-12 | `/checkout`, `/payments/verify`, PaymentProvider | API checkout_creates_single_order; API failed_payment_keeps_draft; E2E-W pay_success_fake; E2E-W pay_fail_fake | S6 | Planned |
| EMPLOYER-011 | Must | Publish only after server-confirmed payment | BRL-06/12, PLT-04, US-ER-03 | R-12 | `fulfil_order` idempotent; webhook inbox | API return_url_alone_does_not_publish; API delayed_webhook_pending_then_publish; API duplicate_webhook_single_publication; API invalid_signature_rejected; API amount_mismatch_flags_exception; DB fulfil_order_idempotent | S7 | Planned |
| EMPLOYER-012 | Must | View draft, pending, active, expired, paused, removed jobs | PID EMR-07 | R-07, R-13 | employer RLS; `employer_job_action`; expiry cron | DB job_transitions_matrix; DB expire_jobs_cron; E2E-W pause_resume_close | S7 | Planned |
| EMPLOYER-013 | Should | Edit non-critical fields; version material changes | D-16 | R-14 | `employer_update_job` + `job_versions` | DB locked_fields_after_application; DB edit_writes_version | S7 | Planned |
| EMPLOYER-014 | Must | Applicant list for own jobs | BR-009, PID EMR-08, US-ER-04 | R-15 | `employer_applicants` (scope by role and assignment, D-95; filters job, status, education, experience, skill, name, date; offset pagination) at `/applicants` | DB applicant-tracking: visibility by role/assignment, other company and candidate refused, suspension blocks, filters; U portal employer-e6 filter parsing; E2E-W applicants pages need sign-in | E6 | Built (E6, D-110) |
| EMPLOYER-015 | Must | Applicant profile + CV only if provided and permitted | PID EMR-09, BR-015 | R-16 | `employer_application` (snapshot, consent notice version, history); `POST /api/v1/files/cv` → `employer_cv_access` (scope, 200/day, `data_access_log` + audit) → 60 s signed URL | DB applicant-tracking: CV access logged, other company / no CV / infected refused, storage not readable by employers, rate limit; U portal employer-e6 CV route (cross-site 403, refusal never signs); E2E-W CV route POST-only and same-origin | E6 | Built (E6, D-110) |
| EMPLOYER-016 | Must | Update status with the supported list | PID EMR-10, US-ER-05 | R-15, R-16 | `employer_set_application_status` (state machine, corrections with note and 7-day window, history, candidate notification); `schedule_interview` / `reschedule_interview` / `cancel_interview`; `add_application_note` | DB applicant-tracking: pipeline, corrections, direct writes denied, notes private and append-only, interview validation, mirror and cancel; U portal employer-e6 status menu and actions | E6 | Built (E6, D-110) |
| EMPLOYER-017 | Must | Candidate Database Coming Soon; no search/preview/purchase/export/unlock | BR-011, BRL-10, PID EMR-12 | R-06, R-19 | no data path (ARCHITECTURE §5.5) | DB employer_reads_zero_candidate_rows; E2E-W coming_soon_has_no_controls; A11Y coming_soon_not_focusable | S5 | Planned |
| EMPLOYER-018 | Must | Emails: payment success/publication, new applications; preferences | PLT-03 | R-20 | outbox → EmailProvider; templates en/te | API publish_enqueues_email_once; API email_failure_does_not_rollback; U email_templates_no_pii_subject | S7, S8 | Planned |
| EMPLOYER-019 | Should (built — D-04) | Payment history: order ref, package, amount, date, status, job | PID EMR-11 | R-17, R-18 | RLS `orders`; receipt route | DB orders_own_company_only; E2E-W billing_lists_order | S7 | Planned |
| EMPLOYER-020 | Should | Dashboard: active jobs, applications, performance | — | R-06 | `employer_dashboard()`; `job_daily_stats` | DB dashboard_own_company_only; E2E-W dashboard_counts | S8 | Planned |
| EMPLOYER-021 | Should | Contact support; report abuse/applicant issue | BR-013 | R-16, R-21 | `submit_report` (candidate target via application) | DB employer_report_only_own_applicants | S8 | Planned |

### 2.3 Admin web (ADMIN)
| PRD ID | Pri | Requirement (short) | Cross-ref | Screens | Backend / domain | Tests | Slice | Status |
|---|---|---|---|---|---|---|---|---|
| ADMIN-001 | Must | Dedicated account + strong auth | PID ADM-01 | A-01 | invite-only; TOTP aal2; admin host cookies | DB admin_policies_require_aal2; E2E-W admin_mfa_enrol; E2E-W employer_session_rejected_on_admin_host | S1, S9 | Planned |
| ADMIN-002 | Must | Role-based permissions (super, ops, finance, viewer) | BR-001, PLT-01 | A-17 | `admin_users`, `has_permission`, matrix in shared | U permission_matrix; DB each_admin_rpc_checks_permission; E2E-W analyst_cannot_refund | S9 | Planned |
| ADMIN-003 | Must | Counts: candidates, employers, active jobs, applications, orders, revenue, reports | BR-014, PID ADM-02 | A-02 | `admin_dashboard_metrics(filters)` | DB metrics_match_source_counts | S9 | Planned |
| ADMIN-004 | Must | Search/view candidates; status; data requests | PID ADM-03 | A-03, A-04, A-19 | `admin_set_account_status`; `data_requests`; access log | DB suspend_requires_reason_and_audits; DB candidate_view_logged; E2E-W suspend_candidate | S9 | Planned |
| ADMIN-005 | Must | Search/view employers; suspend/reactivate with reason + history | US-ADM-01 | A-05, A-06 | same + suspension cascades (D-50) | DB suspended_company_jobs_hidden; DB suspended_company_cannot_checkout | S9 | Planned |
| ADMIN-006 | Must | Search/view/pause/hide/remove/restore listings with reason | BRL-07, US-ADM-02, PID ADM-04 | A-07, A-08 | `admin_moderate_job` | DB moderation_transitions; E2E-W hide_job_disappears_from_feed | S9 | Planned |
| ADMIN-007 | Must | Report queue with state + resolution notes | BR-013, PID ADM-08 | A-09, A-10 | `reports`, `admin_update_report`, `moderation_actions` | DB report_lifecycle; E2E-W resolve_report_with_action | S9 | Planned |
| ADMIN-008 | Must | Orders/payments with gateway refs | PID ADM-07 | A-11, A-12 | RLS `payments.read`; exceptions view | DB finance_reads_orders; E2E-W exception_visible | S9 | Planned |
| ADMIN-009 | Should | Refunds limited to finance/super, audited | D-33 | A-12 | `/admin/refunds` → provider refund; webhook refund events | API refund_requires_finance; API refund_idempotent; DB refund_audited | S9 | Planned |
| ADMIN-010 | Should (built — D-04) | Manage sectors, categories, education, experience, shifts, localities | PID ADM-05 | A-14 | `admin_upsert_taxonomy`, reorder, deactivate | DB deactivated_option_hidden_but_history_valid; E2E-W add_category_visible_in_app | S9 | Planned |
| ADMIN-011 | Should (built — D-04) | Configure packages | PID ADM-06 | A-15 | `admin_upsert_package` + audit; snapshot in order_items | DB price_change_does_not_alter_past_orders; DB only_finance_super_edit_packages | S9 | Planned |
| ADMIN-012 | Must | Filter metrics by date, sector, category, status; export restricted reports | BR-014, PID ADM-09 | A-02, A-13 | metrics RPC; `/admin/exports` (purpose, confirm, logged) | API export_requires_permission; DB export_logged; U csv_excludes_unneeded_pii | S9 | Planned |
| ADMIN-013 | Must | Audit high-impact actions | PLT-05 | A-18 | `audit.audit_log` triggers + RPC writes | DB audit_append_only; DB key_actions_write_audit | S1, S9 | Planned |
| ADMIN-014 | Should | Prohibited content/report categories + policy links | D-38 | A-16 | taxonomy kinds + `app_settings` | E2E-W new_report_reason_in_app | S9 | Planned |
| ADMIN-015 | Could | Support issue handling | D-37 | — | — | — | — | **Deferred** |
| ADMIN-016 | Must (D-67) | Review Samarth Rewards payouts and held referrals; record manual payments | brief §9, D-67, D-74 | A-20 | `rewards.manage` (finance, super admin); `admin_payout_requests`, `admin_review_payout`, `admin_mark_payout_paid`, `admin_referral_flags`, `admin_review_referral_flag` (state checks, notes, audit) | DB rewards.test payout / flag / access tests; U portal rewards-admin form parsing (5), nav permission | S7 | Built (S7): server actions run as the admin (aal2 JWT, never the service role); no money moves from Samarth |

---

## 3. Business rules and BRD requirements (cross-check)
| ID | Rule | Enforced by | Test |
|---|---|---|---|
| BR-001 / PLT-01 | Distinct role experiences, backend-enforced | role trigger, RLS, middleware | DB role_matrix suite |
| BR-002 / BRL-01 / PID BR-01 | Vizag-only jobs & employers | locality FK + check `city.is_launch_city` | DB non_launch_city_rejected |
| BR-003 / BRL-02 | Multi-sector, configurable taxonomy | `sectors`, `job_categories` seed covers PID §4.2 | DB seed_has_multi_sector |
| BR-004 / BRL-03 / PID BR-03 | Profile usable without CV | apply checks exclude CV | DB apply_without_cv |
| BRL-04 | Must be authenticated to apply | RPC requires candidate role | DB anon_cannot_apply |
| BRL-05 | Company info before posting | `job_is_publishable` requires `companies.profile_completed_at` | API checkout_requires_company_profile |
| BRL-06 / PID BR-05 | Publish after confirmed payment, no pre-approval | `fulfil_order` / `publish_with_credit` only | DB no_other_path_to_active |
| BRL-07 | Admin may pause/hide/remove | `admin_moderate_job` | DB moderation_transitions |
| BRL-08 / PID BR-08 | Validity starts at publication | `expires_at` set in fulfilment | DB expiry_from_published_at |
| BRL-09 | Fees/validity shown before payment | R-10/R-11 | E2E-W totals_visible_before_pay |
| BRL-10 / PID BR-10 | No database/bulk access | §5.5 guard | DB employer_reads_zero_candidate_rows |
| BRL-11 / PID BR-02 | Candidates never charged | no candidate payment path | DB candidate_cannot_create_order |
| BRL-12 | Payment from verified callbacks only | verify + webhook | API return_url_alone_does_not_publish |
| BRL-13 / BRL-14 / PID BR-12 | No guarantee; employer responsible | copy on Selected status, employer terms checkbox | M copy review |
| PID BR-06 | Mandatory validation + automated checks | zod + SQL + basic content rules (blocked phrases e.g. "registration fee") | U prohibited_phrase_check |
| PID BR-09 | Featured ≠ guarantee | copy on package card | M copy review |
| PID BR-11 | Separate opt-in consent | D-09 (model only) | — |
| PLT-06 | Analytics events | §6 catalog | U event_props_allowlist |

## 4. Edge cases (PRD §19)
| Scenario | Handling | Test |
|---|---|---|
| OTP delayed / not received | countdown, resend within limits, guidance | E2E-M otp_resend_after_countdown |
| User changes mobile number | OTP on new number; ownership preserved | API change_phone_requires_otp |
| CV upload fails | retry; profile/apply not blocked | E2E-M cv_upload_failure_retry |
| Job expires during application | re-check in `apply_to_job`, clear message, refresh state | DB apply_after_expiry_rejected |
| Duplicate apply tapped twice | idempotency key + unique constraint → existing app | API double_tap_same_key |
| Network lost during apply | on reconnect query by idempotency key before retry | U apply_retry_checks_existing |
| Return URL but delayed webhook | "Confirming" + poll; publish only on verification | API delayed_webhook_pending_then_publish |
| Duplicate webhook | event-id inbox + `FOR UPDATE` → one order, one publication | API duplicate_webhook_single_publication |
| Paid but publish fails | `fulfilment_status=failed`, retries, admin exception | API publish_failure_retried_then_exception |
| Critical edit after applicants | locked fields (D-16) | DB locked_fields_after_application |
| Admin removes job with applications | new applies blocked, history kept, neutral state | DB removed_job_keeps_applications |
| Employer suspended | D-50 | DB suspended_company_* |
| Push permission denied | status visible in app + info Banner | E2E-M permission_denied_shows_banner |
| Telugu translation missing | English fallback + logged key; CI parity check | U i18n_fallback_logs |
| Candidate has no CV | "CV not provided" | E2E-W no_cv_state |
| Zero search results | EmptyState naming the filter + reset | E2E-M filter_zero_results_reset |

## 5. Non-functional and security
| Ref | Requirement | Approach | Verification |
|---|---|---|---|
| PRD §15 Usability | plain language, progressive disclosure | DS voice rules; 3-step profile | M usability with local users |
| PRD §15 Localization / PLT-02 | all labels, messages, emails in en+te | shared catalogs; CI parity | U i18n parity; M native review |
| PRD §15 Performance | p95 targets (D-24) | keyset pagination, indexes, skeletons | perf smoke on test device |
| PRD §15 Security / §20 | hashing, OTP limits, RBAC, sessions, file protection | ARCHITECTURE §5.4, §6 | DB/API negative suites; ASVS L1 checklist |
| PRD §15 Privacy | minimum data, notices, data requests | D-08–D-12, `consents`, `data_requests` | M legal review |
| PRD §15 Reliability | idempotent apply and payment | unique keys, inbox, outbox | API idempotency suite |
| PRD §15 Compatibility | Android matrix; current browsers; tablet | D-46; responsive DS breakpoints | M device matrix; E2E-W viewport 768 |
| PRD §15 Observability | logs/metrics for auth, posting, payment, publication, apply, status, notification | pino + Sentry adapter + outbox status | M log review (no PII) |
| PRD §15 Accessibility | contrast, scalable text, labels, no colour-only | DS tokens; axe; TalkBack | A11Y suites |
| PRD §15 Backup | defined, tested | D-25 | M restore drill |
| Master prompt §7 | no secrets client-side | server-only imports, CI grep (`scripts/check-client-secrets.mjs`), gitleaks | CI (`pnpm secrets:check`) |

## 6. Analytics event catalog (unified — D-42)

Employee brief events (S1, D-65..D-71) go through `public.track_event`: an allowlist of names, PII-like keys dropped server-side, a salted user hash instead of the user id, and rate limiting. Emitted now: `onboarding_started`, `otp_verified`, `onboarding_step_completed` {step}, `onboarding_completed`, `cv_uploaded`, `referral_code_applied`, `referral_link_shared` (S7, no payload), `language_changed`. Server-side (S8, `app = 'server'`): `application_status_changed`, `referral_registered`, `referral_qualified`, `referral_reward_unlocked`, `payout_requested`. They map to the `employee_signup_*` / `profile_*` rows below for reporting.

| Event (canonical) | Alias (other doc) | Emitted from | Allowed props |
|---|---|---|---|
| employee_signup_started | employee_otp_requested (PRD) | E-05 | language, app_version |
| employee_signup_completed | employee_otp_verified (PRD) | E-06 | result, duration_ms, is_new_user |
| profile_started | — | E-07 | step |
| profile_completed | candidate_profile_saved (PRD) | E-07/E-14 | completion_percent, fields_completed |
| cv_uploaded | — | E-15 | size_bucket, mime |
| job_feed_viewed | — | E-02 | language, locality_id, is_guest |
| job_search | job_search_performed (PRD) | E-02 | query_present, result_count |
| job_filter_used | — | E-03 | filter_keys |
| job_viewed | job_detail_viewed (PRD) | E-04 | job_id, source, sector_id |
| application_started | — | E-08 | job_id |
| application_submitted | job_application_submitted (PRD) | `apply_to_job` (server) | application_id, job_id |
| application_status_changed | — | RPC (server) | application_id, old_status, new_status, actor_kind |
| employer_signup_completed | employer_registered (PRD) | R-02 | sector_id |
| company_profile_completed | — | R-05 | sector_id |
| job_draft_created | — | R-08 | sector_id, category_id |
| job_checkout_started | checkout_started (PRD) | `/checkout` | order_id, package_codes, amount_paise |
| payment_succeeded / payment_failed | — | fulfilment / webhook | order_id, provider, amount_paise, error_code |
| job_published / job_paused / job_closed | — | server transitions | job_id, package_code |
| applicant_list_viewed | — | R-15 | job_id, applicant_count |
| job_reported | candidate_report_submitted (PRD) | `submit_report` | target_type, reason_code |
| admin_moderation_action | — | admin RPCs | actor_role, action, target_type, reason_code |
| employer_repeat_purchase | — | fulfilment (2nd+ paid order) | order_id, prior_paid_orders |
| candidate_contact_clicked (PID) | — | R-16 call link | application_id |

No event may carry OTPs, passwords, CV contents, phone numbers, emails or names. User ids are salted-hashed (`U event_props_allowlist`).
