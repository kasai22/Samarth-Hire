# Release readiness report: Samarth MVP

Written for: the product owner deciding whether, and when, Samarth goes live.

Date: 2026-12-06. Branch: `release/mvp-rc` (local only; nothing pushed, merged or deployed).

## Recommendation

**NOT READY for public launch.**

**READY as a release candidate** for hosted staging and internal testing, once the five pending
database migrations are applied to the development project (H-01).

The software is complete for the MVP scope and well tested. What stops launch is outside the code:
- **Legal:** no approved legal documents (H-14).
- **Money:** no live payment gateway (H-10, H-11), and prices, GST and refund policy not approved
  (H-12, H-13).
- **Infrastructure:** no production database, hosting, domains, email or SMS (H-30 to H-41).
- **Proof:** no hosted end-to-end or restore drill (H-03, H-31).
- **Language:** no native Telugu review (H-20).
- **Google Play:** no signing approval or Play listing (H-50 to H-56).

Each is listed with an owner in `HUMAN_ACTIONS_REQUIRED.md`. None of them can be done by
engineering alone.

## 1. What was delivered (release phases 0–7)

| Phase | Commit | Result |
|---|---|---|
| 0: Repository health | `6c66886` | Baseline green; CI workflow; README |
| 1: Admin operations | `da63252` | Full admin console: dashboard, employers and verification, candidates, jobs and moderation, live-edit queue, reports, orders and exceptions, refunds, rewards, data requests with controlled erasure, audit viewer, settings |
| 2: Employer portal | `0377b6d` | Dashboard KPIs, analytics, notifications inbox, support page |
| 3: Candidate app | `cf4ce69` | Telugu review package, accessibility fixes, quality audit |
| 4: Integrations (all off) | `91601e5` | Email (Resend), India SMS with DLT (MSG91 via the Supabase hook), refund webhooks, reconciliation, error reporting, delivery log, nonce-based CSP, scheduler endpoint |
| 5: Business and legal inputs | `dce307f` | Decision list, legal drafts, pricing and GST worked examples, retention proposal |
| 6: Quality | `4316090` | Accessibility, performance and resilience tests; HttpOnly cookies; HSTS; security review; QA report; backup runbook |
| 7: Release preparation | this commit | Deploy and cron config, production origin guard, SMS hook accepted by the auth check, Android permissions trimmed, version 1.0.0, Play docs, runbooks, traceability, this report |

## 2. Evidence

| Check | Result |
|---|---|
| `pnpm check` (tokens, i18n, auth config, secrets, typecheck, lint, all unit and database tests) | Pass: database 305, portal 169, Android app 132, shared 29, i18n 4, design tokens 5; repository scripts 21 (auth config and Admin bootstrap 15, Telugu review tool 6) |
| Portal production build | Pass |
| Browser tests on the production build | 54 pass: host separation, auth pages, headers and CSP, webhooks, scheduler, accessibility (7 pages, 0 WCAG violations), page weight, slow network, error states |
| Brief security tests | All 11 automated (`QA_REPORT.md` §3) |
| Security review | No high or critical findings open (`SECURITY_REVIEW.md`) |
| Dependencies | 2 moderate advisories in build tooling only; accepted |
| Requirements | Every PRD row has a status with evidence; the honest exceptions are listed in §4 (`REQUIREMENTS_TRACEABILITY.md`) |

## 3. Not proven yet (blocks launch)

| Item | Why it is not done | Action |
|---|---|---|
| Hosted development database is 5 migrations behind | Applying them needs explicit permission, which this session did not have | H-01 |
| Hosted end-to-end journeys | Depend on H-01 and synthetic credentials | H-03 |
| Device tests (TalkBack, low-end phone, CV upload after the permission change) | Need physical phones | H-04 |
| Hosted restore drill | Needs a plan with backups, and Docker or the dashboard | H-31 |
| Telugu | Machine-drafted; **not** reviewed by a native speaker | H-20 |
| Legal documents | Drafts; **not** legally approved | H-14 |

## 4. Scope gaps the owner should know about

These are deliberate and documented, not defects:
- **Live payments are not built** (D-106, `INTEGRATIONS.md` §4). Production refuses the fake
  provider, so a production launch with paid posting needs H-10 and H-11 first. The alternative is
  launching with Razorpay test mode only for a closed pilot, which is the owner's call.
- **Employer emails** other than team invitations (payment success, new applicant) are not built.
  Employers have the in-app notifications inbox (EMPLOYER-018, Partial).
- **Employers cannot report an applicant** in the app; they use support (EMPLOYER-021, Partial).
- **Admin taxonomy editor, metric filters and CSV exports** are deferred (D-112).
- **Expo push receipts** are not built (`SECURITY_REVIEW.md` R-5). **Android crash reporting** is
  built but off until its DSN is set (R-4, H-39).
- **Bounce and complaint webhooks** for email are not connected.

## 5. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| SMS abuse running up costs once SMS is on | Medium | Money | Indian numbers only, cooldowns, rate limits; add CAPTCHA and a spend alert (H-37) |
| Hosted configuration differs from what the code expects (auth hooks, SMTP, URL allowlist) | Medium | Sign-in failures | Hosted settings checklist (`SECURITY_REVIEW.md` §3) and the hosted journeys (H-03) |
| Telugu wording confuses users | Medium | Trust, completion rates | Native review before launch (H-20) |
| Data residency expectations (dev project is in Tokyo) | Low–medium | Legal, latency | Production in Mumbai (H-30) |
| A single Admin is a single point of failure | Medium | Moderation and refunds stall | Authenticator backup; documented recovery (`ADMIN_OPERATIONS.md`) |

## 6. Suggested order to launch

1. H-02, H-01, then H-03 and H-04 on the development project: proves the release candidate.
2. In parallel, the long lead-time items: DLT registration (H-36), merchant KYC (H-10), legal review
   (H-14), Telugu review (H-20), Play developer account (H-51).
3. Production project, hosting, domains and providers (H-30 to H-41); restore drill (H-31).
4. Live-payment build after written approval (H-11).
5. Internal testing track on Google Play (H-52 to H-56), then a staged rollout and a closed pilot
   with a small number of employers in Visakhapatnam.
6. Re-assess this report; the recommendation changes to **Ready** when every "Yes" row in
   `HUMAN_ACTIONS_REQUIRED.md` has evidence.
