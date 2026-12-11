# Security review (release Phase 6)

Written for: the engineer or security reviewer signing off the MVP, and the product owner deciding
on the open items.

Date: 2026-12-06. Scope: the employer portal and admin console (`apps/portal`), the database
(`supabase/migrations`), and the candidate Android app (`apps/employee`). This is an internal
engineering review against the code in this branch. **It is not an external penetration test.**
Recommendation R-1 below is to commission one before or soon after launch.

## 1. What was checked, and how

| Area | Check | Evidence | Result |
|---|---|---|---|
| Row Level Security | Every table in `public` has RLS on; per-role reads and writes | `packages/db-tests/test/rls.test.ts` (31 tests), run on every migration from scratch | Pass |
| Function privileges | Client roles can execute only an allowlist of RLS helpers and RPCs; gateway, scheduler and delivery functions are `service_role` only | `rls.test.ts` "client roles can execute only the RLS helper allowlist"; `integrations.test.ts` | Pass |
| `security definer` functions | Each pins `search_path` (prevents search-path hijacking) | Scan of all migrations: **261 of 261** set `search_path = ''` | Pass |
| Status, payment and moderation columns | No client write grant on any of them; state changes go through RPCs with transition checks | `rls.test.ts`, `parity.test.ts` (state machines, permission matrices SQL ↔ TypeScript) | Pass |
| Audit trail | Audit log, status history and credit ledger are append-only; clients cannot forge audit entries or touch rate limits | `rls.test.ts` | Pass |
| Candidate personal data | Employers never read candidate profile tables directly; even Admins read candidate PII only through logged RPCs | `rls.test.ts` | Pass |
| Files | Candidates upload CVs only into their own folder; employers and other candidates cannot read a CV object; employer logos only in the company's folder | `rls.test.ts` (storage policies) | Pass |
| Admin access | Admin data needs an active Admin with TOTP MFA (`aal2`); separate host and cookie name | `rls.test.ts`, `e2e/admin-auth.spec.ts` | Pass |
| Host separation | Employer and admin sessions never cross hosts (host-only cookies with per-surface names); cross-host paths are 404 | `e2e/shell.spec.ts`, `e2e/admin-auth.spec.ts` | Pass |
| Session cookies | `SameSite=Lax`, `Secure` in production, and **`HttpOnly` (changed in this phase)**. The portal has no browser-side Supabase client, so no script needs the token. | `src/proxy.ts`, `src/server/supabase.ts` | Pass. Confirm the flags in DevTools during the hosted journey (QA_REPORT §4). |
| Security headers | CSP with per-request nonce and `strict-dynamic`; `X-Frame-Options: DENY`; `frame-ancestors 'none'`; `nosniff`; `Referrer-Policy`; `Permissions-Policy`; COOP; **HSTS (added in this phase)**; no `X-Powered-By` | `e2e/shell.spec.ts`, `e2e/integrations.spec.ts` | Pass |
| Client secrets | No service-role or secret key in any committed file or in the app bundle; no public env var named like a secret | `pnpm secrets:check` (in `pnpm check`) | Pass |
| Auth configuration | Test OTP numbers limited to a fictional range; a production remote with test OTPs or without a real SMS provider fails | `pnpm auth:check` | Pass for the repository config. The hosted settings are checked by hand (§3). |
| Payments | Webhook signature verified over the raw body; events idempotent by event id; only `rzp_test_` keys accepted; production refuses the fake provider; no live-mode code path | `apps/portal/test/employer-e5.test.ts`, `test/integrations.test.ts`; `packages/db-tests/test/checkout-payments.test.ts` | Pass |
| Refunds | Admin only, with reason and a separate approval step; refund webhooks matched by our id; amount or gateway-id mismatch refused and alerted | `admin-operations.test.ts`, `integrations.test.ts` | Pass |
| Logs and error reports | OTPs, tokens, phone numbers, emails and keys redacted; request headers, cookies, bodies and query strings never attached; delivery log stores only an HMAC of the recipient | `apps/portal/test/server.test.ts` (redaction), `test/integrations.test.ts` | Pass |
| Rendering | `dangerouslySetInnerHTML` used once, for static, build-time SVG icons (`Icon.tsx`); no user content reaches it | Code search | Pass |
| Service-role client | `serviceClient()` imported only by `server-only` modules | Code search | Pass |
| Abuse limits | Database rate limits on apply, reports, data requests, payout requests, referral codes and shares, push tokens, CV downloads, team invitations, application notes, Admin CV access and analytics; Supabase Auth limits on sign-in, OTP verification and resend cooldowns | Migrations; `supabase/config.jsonc` | Pass (see R-3) |
| Android | Only `EXPO_PUBLIC_*` values in the bundle; `allowBackup: false`; no Firebase service-account key; `RECORD_AUDIO` and `SYSTEM_ALERT_WINDOW` blocked | `EMPLOYEE_APP_QUALITY.md` §4 | Pass |
| Dependencies | `pnpm audit --prod` | 2 moderate advisories (below) | Accepted, tracked |

### Dependency advisories

`pnpm audit --prod` reports two **moderate** advisories, both in `minimatch` (regular-expression
denial of service), reached only through `@expo/fingerprint`. That package is Expo build tooling: it
runs on the build machine with the repository's own file patterns, never on user input, and is not
in the app bundle or on the server. **Accepted for launch.** Re-check when the next Expo SDK patch
lands. There are no high or critical advisories.

## 2. Changes made in this phase

1. Session cookies are now `HttpOnly` on both hosts.
2. The app sends `Strict-Transport-Security: max-age=63072000` itself, instead of relying only on
   the hosting platform.

## 3. Hosted settings to check by hand

These live in the Supabase dashboard, not in the repository, so no automated test covers them.
Owner: the engineer setting up each environment. Each is also listed in
`HUMAN_ACTIONS_REQUIRED.md`.

1. **Authentication → Providers → Phone:** test OTP numbers removed in production; SMS OTP expiry
   set to match the SMS text ("expires in 5 minutes", that is 300 seconds).
2. **Authentication → Rate limits:** match `supabase/config.jsonc`, with email sending raised once
   custom SMTP is on.
3. **Authentication → Multi-factor:** TOTP enabled.
4. **Authentication → Sessions:** the Admin idle timeout once D-96 is decided.
5. **Authentication → URL configuration:** site URL and redirect allowlist contain only the real
   app and admin origins, plus `samarth://` for the app. No wildcards.
6. **Database → Extensions:** `pg_cron` enabled and the six `samarth-*` jobs present.
7. **API keys:** the service-role key exists only in the hosting environment's server variables.

## 4. Open items and recommendations

| # | Item | Severity | Blocks launch | Owner |
|---|---|---|---|---|
| R-1 | Commission an external penetration test of the portal, admin console and API. | Medium | No, but strongly advised before scaling beyond the pilot | Product owner |
| R-2 | **CAPTCHA before switching SMS on.** Candidate OTP sign-in can be abused to send SMS at Samarth's cost ("SMS pumping"). Mitigations in place: Indian numbers only (`indianMobile`), a 30-second resend cooldown, per-IP limits on sign-in and verification. Supabase supports Cloudflare Turnstile or hCaptcha for OTP requests. This needs an app change (the widget) and a provider choice. | Medium | Recommended before real SMS is on | Product, Engineering |
| R-3 | A daily SMS spend alert at the SMS provider (MSG91 balance alert), as a backstop to R-2. | Low | No | Operations |
| R-4 | Android crash reporting is built (Sentry, redacted) but **off until the DSN is set** (H-39, `INTEGRATIONS.md` §5). Use Play Console vitals until then. | Low | No | Engineering |
| R-5 | Expo push receipts are not read yet, so tokens of uninstalled apps are retired only on the next send attempt. Privacy impact: none. | Low | No | Engineering |
| R-6 | Bounce and complaint webhooks for email are not connected. | Low | No | Engineering |
| R-7 | Rotate the development service-role key before launch if it has ever been shared outside the hosting environment. | Medium | Yes, if it was shared | Product owner |

No high or critical findings are open.
