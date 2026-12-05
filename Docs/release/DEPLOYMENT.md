# Deployment runbook (employer portal and admin console)

Written for: the engineer who deploys the portal, and the owner who approves each production
release.

**Nothing has been deployed to production.** The first production deployment needs the owner's
approval and the launch-blocking items in `HUMAN_ACTIONS_REQUIRED.md`.

## 1. Shape of the deployment

- One Next.js 16 application (`apps/portal`) serves two hosts:
  - the **app host** (employers), for example `app.<domain>`;
  - the **admin host** (Samarth's Admin), for example `admin.<domain>`.
- `src/proxy.ts` routes by host: admin pages exist only on the admin host, employer pages and APIs
  only on the app host. Sessions use host-only cookies with different names, so the two never mix.
- A production server **refuses to start** when:
  - the two origins are not `https`;
  - they name the same host;
  - payments are `fake`.
- The database, auth and storage are Supabase. Scheduled database work runs inside Postgres
  (pg_cron). Portal work (push, reconciliation, cron health) runs when the scheduler calls
  `/api/v1/internal/run-jobs`.

## 2. Hosting configuration (Vercel; any Node 24 host works)

`apps/portal/vercel.json` holds what can live in the repository:

| Setting | Value | Why |
|---|---|---|
| `regions` | `bom1` (Mumbai) | Next to a Mumbai Supabase project. If production stays in Tokyo, change to `hnd1`. |
| `crons` | `/api/v1/internal/run-jobs` every minute | Vercel sends `Authorization: Bearer $CRON_SECRET`. Per-minute crons need a paid Vercel plan, and crons run only on the production deployment. |
| `installCommand` / `buildCommand` | `pnpm install --frozen-lockfile` / `pnpm build` | Locked dependencies |

Set in the Vercel project (not in the repository):
1. **Root directory** `apps/portal`, with "Include files outside the root directory" on (the
   workspace packages). Node.js 24.
2. **Domains:** add both the app host and the admin host to the same project, for production.
3. **Environment variables:** per environment, from `ENVIRONMENT_SETUP.md` §2. Set
   `SAMARTH_ENV=production` for Production and `SAMARTH_ENV=preview` for Preview. Mark secrets as
   sensitive.
4. **Deployment protection** on preview deployments (Vercel Authentication), so previews are not
   public.

**Preview deployments and the admin console:** a preview gets one URL, which is treated as the app
host. To use the admin console on a preview, give the preview branch a second domain and set
`NEXT_PUBLIC_ADMIN_ORIGIN` to it for that branch. Otherwise test the admin console locally.

**Other hosts:** run `pnpm --filter @samarth/portal build`, then
`pnpm --filter @samarth/portal start`, behind a TLS-terminating proxy that passes the original
`Host` header. Point any scheduler at the run-jobs URL every minute with the bearer secret.

## 3. DNS and TLS (owner action; production DNS is not changed by engineering)

| Record | Points to |
|---|---|
| `app.<domain>` | CNAME to the hosting provider (Vercel shows the exact target) |
| `admin.<domain>` | CNAME to the hosting provider |

- TLS certificates are issued by the host.
- The app sends `Strict-Transport-Security: max-age=63072000` on both hosts.
- **Owner decision:** add `includeSubDomains` and HSTS preload only when every subdomain of the
  domain is permanently https; preload is hard to undo.
- Email DNS (SPF, DKIM, DMARC) is in `INTEGRATIONS.md` §1.

## 4. External callbacks to register after the first production deployment

| Where | URL |
|---|---|
| Razorpay → Webhooks | `https://<app host>/api/v1/payments/webhook`, events in `INTEGRATIONS.md` §4 |
| Supabase → Auth → Hooks → Send SMS | `https://<app host>/api/v1/auth/send-sms` |
| Supabase → Auth → URL configuration | Both origins and `samarth://**` |
| Uptime monitor | `https://<app host>/api/health` and `https://<admin host>/api/health`, every minute |

## 5. Health checks and monitoring

- `GET /api/health` answers `{"status":"ok"}` on both hosts. It reveals nothing about configuration.
- `GET /api/v1/internal/run-jobs` with the bearer secret answers 200 when every task is `ok` or
  `not_configured`, and 500 when one failed. The scheduler shows failures, and each failure is also
  sent to the error reporter.
- pg_cron health is part of run-jobs (`cron` task). It reports failed runs of the six database jobs.
- Error reporting: `ERROR_REPORTER=sentry` (`INTEGRATIONS.md` §5).
- **Set up (owner):** an uptime monitor on both health URLs with alerts to the on-call phone, plus
  error-reporter alerts on new issues.

## 6. Releasing a new version

1. Everything is merged to `main` through a reviewed pull request, and CI is green.
2. Tag the release: `git tag vX.Y.Z` on the commit to ship.
3. **Database first.** If the release has migrations, apply them following
   `DATABASE_MIGRATIONS.md` §4. Migrations must be compatible with the version still running (add
   before use, remove only after no deployed code needs it), so the order "database, then app" is
   always safe.
4. Deploy the tagged commit to production (Vercel: promote the deployment built from the tag).
5. Smoke test within 10 minutes:
   - both health URLs;
   - employer sign-in;
   - Admin sign-in with MFA;
   - one job search in the app;
   - run-jobs answers 200.
6. Watch error reporting for 30 minutes. If anything is wrong, follow `ROLLBACK.md`.
7. Record the version, time, migrations and smoke results in the release log (the release issue or
   `RELEASE_CHECKLIST.md` copy for that release).

## 7. Release freeze conditions

Do not deploy to production when:
- CI is red;
- a migration has not been on the development project first;
- nobody is available to watch for the following hour;
- the change touches payments, auth or erasure and has not had a second reviewer.
