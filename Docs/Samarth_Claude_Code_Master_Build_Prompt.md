# Samarth — Claude Code Master Build Prompt

You are acting as a **staff-level product engineer, solution architect, senior UX engineer, and QA lead**. Build the Samarth MVP from the supplied Product Initiation Document (PID), Business Requirements Document (BRD), Product Requirements Document (PRD), and Samarth design system.

Your job is to turn these approved inputs into a working, maintainable application—not merely create mockups or a static front end.

## 1. Source files and authority

Read every file in these locations before making changes:

- `docs/requirements/Samarth_Product_Initiation_Document_MVP.docx`
- `docs/requirements/Samarth_Business_Requirements_Document_BRD_MVP.docx`
- `docs/requirements/Samarth_Product_Requirements_Document_PRD_MVP.docx`
- All files under `design-system/` (tokens, typography, colour, spacing, components, patterns, assets, examples, and usage notes).

If the actual filenames differ, locate the corresponding files. Do not assume a document is empty because it is binary or cannot be read by a shell command. Use available document parsing tools or ask me to provide a Markdown/PDF export if you cannot reliably extract its requirements.

Use this decision hierarchy when inputs conflict:
1. Explicit decisions in this prompt.
2. The PRD for detailed product behaviour and acceptance criteria.
3. The BRD for business requirements, scope, business rules and commercial model.
4. The PID for product vision, objectives and high-level constraints.
5. The design system for visual and interaction standards.

Do not silently resolve material contradictions. Record them in `docs/requirements/DECISIONS_AND_ASSUMPTIONS.md`, state the proposed resolution, and ask only when a decision genuinely blocks implementation. For non-blocking gaps, make a conservative assumption, document it, and continue.

## 2. Product summary

Samarth is a two-sided marketplace connecting blue-collar, frontline and entry-level job seekers with employers. The MVP is limited to **jobs located in Visakhapatnam, Andhra Pradesh, India**, but supports multiple sectors (healthcare, hospitality, retail, logistics, manufacturing, facilities and other appropriate sectors). Do not build it as a healthcare-only portal.

Samarth is a job marketplace—not a staffing agency, employer of candidates, payroll provider or employment guarantor.

### Product surfaces

1. **Employee Android application** — candidates create a structured profile, optionally upload a CV, find jobs and apply.
2. **Employer web application** — companies register, publish paid jobs, receive and manage applications.
3. **Admin web application** — Samarth operations manage users, employers, listings, reports, payments, taxonomy and analytics.

All surfaces support **English and Telugu**. Use a coherent shared product identity while respecting platform conventions: Android-native interaction patterns for the employee app and responsive web patterns for employer/admin.

### Approved decisions

- Employee authentication: mobile number + OTP.
- Employer authentication: company email + password. Verify employer email before paid publishing. Do not add mandatory employer mobile OTP unless the approved documents explicitly require it.
- Admin accounts: provisioned/invited by an authorized admin; no public admin sign-up.
- Candidate CV: optional. A structured candidate profile is sufficient to apply.
- Candidate gender and date of birth: do not make mandatory profile fields. Collect only where a documented, lawful business need exists.
- Candidate notifications: Android push notifications.
- Employer notifications: email.
- Employer applicant statuses: Applied, Shortlisted, Contacted, Interview Scheduled, Selected, Rejected. Employees must see their own application status updates in the Android app.
- Job posts do not require routine pre-publication admin approval. After verified successful payment, publish automatically. Admin retains post-publication moderation rights to pause/remove suspicious or prohibited jobs.
- Candidate Database is visible to employers as **Coming Soon** only. No search, preview, paid access, profile unlock, bulk export or profile-pack purchase in the MVP.
- Job seeker registration, browsing and applying are free.
- Proposed commercial defaults (make configurable, not hard-coded): Standard job post ₹399 for 30 days; Featured add-on +₹199 for 7 days; 5-post bundle ₹1,499. Show taxes and final checkout amount clearly according to the approved tax policy.
- Payment gateway: use a provider abstraction. Razorpay is the preferred first provider to evaluate, subject to merchant onboarding and credentials. Do not assume live payment credentials exist.
- Launch geography: Visakhapatnam only. Keep city and taxonomy configurable so future expansion does not require a rewrite.

## 3. Preferred technical direction

First inspect the repository and design-system files. If an existing, working stack is already present, preserve it unless there is a compelling documented reason to change it. Do not replace working project configuration simply because you prefer another stack.

If this is a new repository and no stack has been selected, use this proposed baseline and explain any deviations before implementation:

- **Monorepo:** pnpm workspaces; keep the setup straightforward and avoid unnecessary infrastructure.
- `apps/employee`: React Native + Expo + TypeScript + Expo Router, Android-first.
- `apps/portal`: Next.js App Router + TypeScript for employer and admin web applications, with clearly separated route groups and authorization boundaries.
- `packages/shared`: shared domain types, validation schemas, constants, API contracts and platform-neutral design tokens where useful.
- **Backend:** Supabase Postgres, Auth, private Storage, Row Level Security (RLS), and server-side/Edge Functions as appropriate.
- **Web styling:** use the provided design system. Do not introduce a second visual system. Use the current styling approach found in the design files/repository.
- **Mobile styling:** faithfully adapt the same design tokens and component principles to React Native; do not try to render web-only components inside the Android app.
- **Validation:** use shared schema validation (for example Zod) where appropriate.
- **Testing:** unit/integration tests for business logic and access control; Playwright or an equivalent for web critical paths; suitable React Native/Expo tests for mobile critical paths.

Keep the backend authoritative for permissions, payment verification, job publication and application access. Never place Supabase service-role keys, payment secrets or email-provider secrets in client code.

## 4. Design system — follow it, do not reinvent it

The supplied Samarth design system is the visual source of truth.

Before coding:
1. Inventory all design-system files and identify design tokens, typography, colour palette, grid, spacing, radii, elevation, icon style, buttons, inputs, cards, navigation, tables, modals, alerts and responsive rules.
2. Create a concise `docs/design-system/IMPLEMENTATION_MAP.md` mapping each design-system component/token to its implementation location.
3. Preserve exact brand colours, type hierarchy, spacing rhythm, component states and tone. Do not arbitrarily change the logo, colours, typography or component shape.
4. If an asset or token is missing, use a restrained fallback consistent with the existing system and document it. Do not invent a new brand direction.
5. Build reusable components before duplicating patterns across screens.
6. Include hover, focus, pressed, disabled, loading, error, empty and success states as appropriate.
7. Use realistic content for a local blue-collar employment marketplace. Avoid generic SaaS dashboard filler and lorem ipsum in final UI.

## 5. Product modules to implement

Use the PRD as the definitive screen and requirement inventory. The following is the high-level module map; do not omit a module required by the PRD.

### A. Employee Android app

- Splash/onboarding and English/Telugu language selection.
- Mobile number entry, OTP verification, resend/countdown/error states and logout.
- Candidate profile create/edit, profile-completion indicator and clear explanation of how application data is shared.
- Structured profile fields: full name, current location within Visakhapatnam, education, preferred job category/role, experience, skills and joining availability. Expected salary and preferred shift may be optional. Profile photo and CV are optional. Do not require a CV to apply.
- Private CV upload, file type/size validation, upload progress, retry, replace and delete.
- Job feed with search, filters and sorting. Support sector, job category/role, location/area, salary range, experience, education, shift and recency where those fields exist in the PRD/data model.
- Job details including company, role, number of openings, salary or “not disclosed”, location, shifts, qualifications, experience, responsibilities, benefits, job type and application deadline.
- Apply flow, duplicate-application prevention, clear success/failure feedback.
- My Applications list and details. Show status changes made by the employer.
- Push notification preferences and notifications inbox/list if specified by the PRD.
- Report job, help/support entry, profile settings and account logout/deletion-request pathway.

### B. Employer web application

- Company email/password sign-up, email verification, login, logout, password reset and protected routes.
- Company profile setup/edit: company name, sector, contact person, verified email, business contact details and location; follow the PRD for exact required fields.
- Employer dashboard showing active jobs, draft/expired jobs, applications and relevant summary metrics.
- Job creation/edit flow with draft and preview. Capture all PRD-required job fields: title, sector/category, role, description, openings, location, salary visibility/range, education, experience, skills, shift, job type, benefits and deadline.
- Pricing/package selection, order summary, tax/fee display, checkout and payment outcome states.
- Job publication only after server-verified successful payment. Handle pending, failed, cancelled, duplicate and delayed payment callbacks safely.
- Manage jobs: view, edit where permitted, pause, close, renew/repost and inspect expiry.
- Applicant inbox/list with search/filter where specified; applicant detail view; view/download CV only when candidate uploaded one and only for that job's application.
- Update application status using the six approved statuses. Reflect the update in the candidate app and trigger the relevant push notification.
- Email notification for new applications and transactional events specified by the PRD. A failed email must not undo a successful payment or application.
- Payment history, order/receipt access and transaction status.
- Candidate Database card labelled **Coming Soon** with explanatory copy; it must not expose candidate search, previews, purchase controls or contact details.
- Company profile and account settings.

### C. Admin web application

- Secure admin login with provisioned users and role-based permissions.
- Admin dashboard with aggregate marketplace metrics and date/sector/category filters.
- Employee, employer/company and job search/detail management.
- Post-publication job moderation: review reports, pause/hide/remove a listing, record reason and retain audit trail. Manage fraudulent/repeat-offender accounts according to role permissions.
- Report queue for jobs/accounts and resolution status.
- Sector/category/job taxonomy management (add, rename, reorder, activate/deactivate) without a software release where feasible.
- Job package/pricing configuration with safe audit trail; only authorized admins may change commercial settings.
- Payments/orders/refunds/reconciliation exception visibility. Refund execution must be restricted to authorized roles and must use the payment provider's verified process.
- Analytics and reports: user growth, employers, jobs, applications, job performance, revenue, payment status, employer repeat posting and trust/safety indicators.
- Export only the minimum data required for an authorized operational purpose. Audit exports containing personal data.
- Admin action/audit log.

## 6. Critical domain rules and state transitions

Implement the following as explicit domain logic and test it. Do not bury these rules only in UI code.

### Job lifecycle

Support the lifecycle required by the PRD. At minimum distinguish: Draft → Awaiting Payment → Published → Paused/Closed/Expired. A job must not become Published until the backend verifies payment success or confirms valid purchased post credit. Admin moderation may pause or remove a Published job. An expired/closed job must not accept new applications.

### Payment lifecycle

Track at minimum: Created/Pending, Succeeded, Failed, Cancelled and Refunded (plus any reconciliation/exception state required by the PRD). Create the payment order server-side. Verify provider signature/status and authenticated webhook events server-side. Webhook processing must be idempotent. A browser success redirect is not proof of payment. Delayed callbacks must not prematurely publish jobs. Duplicate callbacks must not duplicate orders, credits or posts.

### Application lifecycle

Use the approved statuses: Applied, Shortlisted, Contacted, Interview Scheduled, Selected, Rejected. Define and validate allowed transitions. Store a timestamp and actor for every status change. The candidate can see only their own applications and status history. Employers can see applications only for jobs owned by their company.

### Candidate privacy and file security

- Candidate information is disclosed to an employer in the context of an application, not through a general candidate directory.
- No employer can access another employer's applicant records.
- Store CVs in private storage. Use authenticated, short-lived signed URLs for permitted access; never public permanent URLs.
- Apply least-privilege RLS and server-side authorization. Test cross-user and cross-company access denial.
- Do not expose personal data in push/email notification previews unnecessarily.
- No paid candidate database, bulk download or profile export in MVP.

### Geography and taxonomy

The employee discovery and employer posting experience must restrict MVP jobs to Visakhapatnam. Store structured location data (city, area/locality and optionally coordinates) rather than hard-coded display strings. Make location rules configurable for future expansion. Sector and category data must be admin-manageable.

## 7. Quality and engineering requirements

- TypeScript strict mode where practical; avoid `any` unless justified.
- Clear separation between UI, domain/business logic, data access and integration adapters.
- Reusable, accessible form controls and consistent field validation.
- Loading, empty, error, offline/network failure and success states for every data-driven workflow.
- Responsive employer/admin web UI for desktop and tablet; mobile browser should remain usable for essential employer tasks.
- Android UI should support small screens, system back navigation and common Android accessibility expectations.
- Use pagination for long job/applicant/admin lists; do not load the entire candidate/job database into the client.
- Search/filter must execute safely and efficiently against indexed fields.
- Add database migrations and seed scripts for development/demo data. Never use production personal data for seeds.
- Keep secrets in environment variables. Provide `.env.example` with placeholder names only. Ensure secret files are gitignored.
- Add structured logging without writing OTPs, passwords, payment secrets, CV contents or unnecessary personal information to logs.
- Add basic rate limiting/abuse protection for OTP requests, sign-in, application submission, report submission and payment initiation where appropriate.
- Add audit events for privileged admin actions, payment state transitions, job moderation and sensitive data export.
- Use proper error boundaries and user-friendly error messages; do not swallow errors silently.
- Do not leave non-functional buttons, fake links, dead navigation or TODO-only critical workflows.

## 8. Analytics events

Implement analytics-ready event instrumentation consistent with the PRD. At minimum consider:

`employee_signup_started`, `employee_signup_completed`, `profile_started`, `profile_completed`, `cv_uploaded`, `job_search`, `job_filter_used`, `job_viewed`, `application_started`, `application_submitted`, `application_status_changed`, `employer_signup_completed`, `company_profile_completed`, `job_draft_created`, `job_checkout_started`, `payment_succeeded`, `payment_failed`, `job_published`, `job_paused`, `job_closed`, `job_reported`, and `employer_repeat_purchase`.

Events should not include CV contents, OTPs, passwords or unnecessary direct identifiers. Keep analytics implementation behind an adapter so the provider can be selected later.

## 9. Required implementation workflow

Work in controlled phases. Do not try to generate the entire product in one giant unreviewed change.

### Phase 0 — Inspect and plan (no code edits)

1. Inspect repository structure, git status, installed tools and existing stack.
2. Read the three requirements documents and every design-system file.
3. Produce:
   - `docs/requirements/REQUIREMENTS_TRACEABILITY.md`: map each PRD requirement ID to app/module, screen, API/domain logic and test.
   - `docs/requirements/DECISIONS_AND_ASSUMPTIONS.md`: conflicts, assumptions, unresolved decisions and owners.
   - `docs/architecture/ARCHITECTURE.md`: proposed application, data, auth, storage, payment and notification architecture.
   - `docs/design-system/IMPLEMENTATION_MAP.md`: design-system-to-code mapping.
   - A phased implementation plan with dependencies and test gates.
4. Identify anything genuinely blocking. Ask concise questions only for those blockers. Otherwise proceed using documented assumptions.
5. Present the plan and wait for my approval before creating or changing application code.

### Phase 1 — Project foundation (after approval)

- Scaffold apps/packages if needed, with reproducible setup commands.
- Configure formatting, linting, TypeScript, environment validation, Git ignore and basic CI checks.
- Add design tokens and shared domain types/schemas.
- Configure Supabase project integration, migrations, RLS policies and private storage structure. Do not push migrations to a remote/prod project without explicit approval.
- Create route/navigation shells for Employee, Employer and Admin.
- Create `.env.example`, README and local setup instructions.
- Make the app boot successfully on Android emulator/device and in a local web browser.

### Phase 2 — Build vertical slices in this order

1. Authentication and role/route protection.
2. Employee onboarding/profile and optional CV upload.
3. Job taxonomy, job feed/search/filter and job details.
4. Application submission and employee application tracking.
5. Employer company profile and job creation.
6. Pricing, checkout and payment sandbox integration.
7. Verified payment → automatic job publication.
8. Employer applicant inbox and status changes; employee push notification.
9. Admin moderation, user/job management, payments and analytics.
10. English/Telugu completeness, accessibility, security hardening and release checks.

For each slice: implement UI using the design system, connect real data, add loading/empty/error states, write tests, run checks, and report exactly what is complete and what remains. Do not move to the next critical slice with failing tests or broken builds.

### Phase 3 — Release hardening

- Execute acceptance tests from the PRD.
- Test OTP, email verification, private CV access, cross-employer isolation, payment success/failure/pending/delayed/duplicate webhook, job expiry, duplicate application and admin moderation.
- Verify English and Telugu across the complete critical journeys.
- Verify no candidate database search or access is exposed.
- Produce a release checklist, known issues list, deployment instructions and operational runbook.

## 10. Definition of Done

A feature is not complete just because the screen looks correct. It is complete only when:

1. It matches the approved design system and PRD behaviour.
2. It uses real backend data or a clearly marked development-only fixture.
3. Permissions and validation are enforced server-side, not only visually.
4. Loading, empty, error, success and disabled states are handled.
5. Unit/integration/e2e tests appropriate to the feature pass.
6. Accessibility and English/Telugu copy are checked.
7. No secrets or unnecessary personal data are exposed.
8. The relevant PRD requirement is marked implemented in the traceability matrix with test evidence.

## 11. How to communicate progress

- Be explicit about what you inspected, changed, tested and could not verify.
- Before large or destructive commands, explain the impact and request approval.
- Never run production migrations, deploy to production, create paid cloud resources, trigger real payments or send real messages without my explicit approval.
- Never invent API keys, credentials, provider configuration or successful integrations.
- If credentials are unavailable, implement the integration boundary and sandbox-ready configuration; document exactly what I must supply.
- Keep commits small and meaningful. Do not commit secrets or generated build artefacts.
- At the end of each phase, provide changed files, commands run, test results, screenshots/preview instructions and the next recommended task.

## 12. Start now

Begin with **Phase 0 only**. Inspect all supplied requirements and design-system assets, then return the architecture recommendation, requirement traceability approach, decisions/assumptions and phased implementation plan. Do not write application code until I approve the Phase 0 plan.
