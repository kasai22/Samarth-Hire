# Repository health report — Phase 0 baseline

Date: 2026-12-05 · Working branch: `release/mvp-rc` (from `main` at `3ec31f0`) · Nothing pushed.

## Git

| Item | Finding |
|---|---|
| Branches | `main` (tracks `origin/main`), `feat/employee-app` (older, fully contained in `main`), `release/mvp-rc` (this work) |
| Remote | `origin` → `github.com/kasai22/Samarth-Hire` (added by the Product Owner). This work is **local only**; pushing is a human action. |
| Earlier audit vs repository | The audit reported 26 uncommitted brand files and no remote. Both changed before this work began: the Product Owner committed the brand assets in `3ec31f0` ("first commit") and added a remote and a one-line README (`1b34f14`). The former `feat/employer-admin` history is now `main`. The working tree was clean at the start. |
| Brand assets | Committed by the Product Owner: lockup, horizontal, mark (each with a reversed variant) in `Design System/assets/Logos/`; Android adaptive icon (foreground, background, monochrome), `icon.png`, `splash-icon.png` + `splash-icon-dark.png`, `notification-icon.png`; portal `public/brand/*`, `favicon.ico`, `icon.png`, `apple-icon.png`. This work does not modify those files. |
| `.gitignore` | Covers `node_modules`, `.env*` (except `.env.example`), keys (`*.pem`, `*.p8`, `*.p12`, `*.jks`, `*.keystore`), `google-services.json`, service-account JSON, build output, Expo native folders, Supabase temp, test reports. `apps/*/.env.local` confirmed ignored. |
| GitHub CLI | Not installed on this machine. CI was prepared as a workflow file; enabling it needs only a push. |

## Toolchain

| Tool | Version | Expected |
|---|---|---|
| Node | 24.18.0 | `>=22` (EAS uses 24.18.0) |
| pnpm | 12.25.1 | `packageManager` pins 12.25.1 |
| Supabase CLI | 3.5.0 (dev dependency) | linked to the **development** project ref `sfxsorstymeppuheclem` (`supabase/.temp/project-ref`) |
| Expo | SDK 58, EAS project `e6224dbf-…`, profiles development / preview / production | — |

## Baseline checks (before any change)

`pnpm check` → exit 0: design tokens in sync, i18n parity (1,572 keys), auth config, client secrets scan,
typecheck, lint, and tests — shared 29, design-tokens 5, i18n 4, portal 127, employee 88, database 269.
`pnpm build:portal` → success.

## Added in Phase 0

- Root `README.md` (replaces the one-line placeholder).
- `.github/workflows/ci.yml`: `pnpm check`, portal production build + Playwright smoke tests, gitleaks secret scan.
  It runs on pull requests and on pushes to `main`. No secrets are required.
- This report.

## Risks carried forward

- Hosted dev database is behind the local migrations (D-89); see Phase 6.
- Integrations are console-only (email, SMS, errors) and Razorpay is test-only; see Phase 4.
