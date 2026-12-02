# Patterns

How components combine into Samarth's core flows. Each pattern names the components and tokens to use.

## Layout and grid

- **Android (compact, < `bp-medium`):** 4 columns, `space-4` margins and gutters. Stack: AppBar → content → BottomNav. Primary CTAs go in a sticky bottom bar (`shadow-md`, `z-sticky`) above the BottomNav or the gesture inset.
- **Tablet (`bp-medium`):** 8 columns, `space-6` margins. Job lists become 2-column JobCard grids.
- **Web (`bp-expanded`+):** 12 columns, `space-8` margins, `space-6` gutters, SideNav at `sidenav-w`, content capped at `container-max`; single-column forms at `form-max`.
- Below `bp-expanded`, SideNav becomes a drawer and DataTables collapse to card lists.

## Candidate: discover → apply

1. **Jobs home:** AppBar (brand) · SearchField (filled) · FilterChip scroll row · JobCard list · BottomNav. Loading = 3 JobCard skeletons; zero results = EmptyState naming the filter.
2. **Job details:** AppBar (standard, share + more) · `h2` title, Pay first, meta rows with icons · Tags (requirements, perks) · employer block with Avatar (company) + verified tooltip · "Report this job" standalone link at the bottom · sticky bar: Save (icon button) + Apply now (`btn--primary --lg --block`).
3. **Apply:** not signed in → OTP sheet (mobile TextField with +91 prefix → OtpInput) → confirm Dialog showing what the employer will see → Toast "Application sent" with View.
4. **Already applied:** the sticky bar is replaced by the StatusBadge + "View application".

## Candidate: track applications

- **My Applications:** Tabs (fill: Active / Closed) · JobCards with StatusBadge top-right, sorted by last update. Unread updates show a `sm-counter` on the BottomNav item.
- **Application detail:** JobCard summary · ApplicationTimeline · Banner (info) if notifications are off.
- **Notifications:** NotificationItem list grouped Today / Earlier.
- A status never only arrives by push; the list always reflects the latest state (PRD).

## Candidate: onboarding and profile

- Language first: a full-screen LanguageSwitch before anything else, remembered per user.
- Profile in 3 steps (Stepper compact): Name → Area (Select / searchable sheet) → Skills (Tags + Checkbox lists). The CV is optional (FileUpload) and never blocks applying.
- Profile screen: Avatar (initials) · ProgressBar "Profile strength" with the next best action · ListItem settings rows · Switches for notifications · Sign out (danger row).

## Employer: post a job → pay → publish

1. Stepper (5): Job details → Requirements → Package → Payment → Published. Drafts autosave between steps.
2. Forms at `form-max`: TextField, Select, Radio choice cards (salary type), Textarea with counter, Checkbox confirmation ("doesn't ask candidates for money").
3. Package: PackageCard radiogroup with Standard pre-selected; total with GST shown above "Pay ₹…" (Primary, loading state while redirecting).
4. Return from the gateway: **never** show success from the return URL. Show the Banner (warning) "Confirming your payment" with an indeterminate ProgressBar until the webhook confirms; then Banner (success) plus the job link. Failure: Banner (danger) "No money was taken. Your draft is saved."
5. Payments history: DataTable with order ID, package, amount (tabular, right-aligned), status badge, linked job.

## Employer: manage applicants

- Breadcrumb · Tabs by stage with counts · DataTable (select, candidate cell, StatusBadge sm, applied date, row Menu with allowed status transitions) · Pagination.
- A status change gives a Toast "Status updated · candidate notified"; bulk changes go through a confirm Dialog naming the count.
- Candidate Database = ComingSoonCard; the SideNav item shows lock + SOON.

## Admin: moderate and operate

- Dashboard: StatCard row (active jobs, applications, open reports, revenue) above charts and tables.
- Report queue: DataTable sorted oldest first; row → detail with Banner showing the reporter's reason; actions Hide listing / Suspend use a destructive Dialog with a required reason field, logged to the audit trail.
- Exports of personal data: confirmation Dialog + a Toast that the export was logged.

## Feedback ladder

| Situation | Component |
|---|---|
| Field problem | Inline error under the field |
| Action done, nothing to decide | Toast |
| Ongoing state of a page (offline, pending payment) | Banner |
| Consequential or irreversible action | Dialog (destructive) |
| Nothing to show | EmptyState |
| Waiting < 1s | No loader · 1–3s Spinner/inline · > 300ms for lists: Skeleton |

## Bilingual layouts

- Design every screen in English and Telugu. Telugu strings run ~30% longer: buttons hug, badges wrap below titles, never truncate a status.
- Switch `font-family` with `lang="te"` (`sm-te`) and use the `te-` text styles; keep numbers, ₹ amounts, order IDs and dates in Western digits in both languages.
- Employer-written content stays in the language it was written in.
