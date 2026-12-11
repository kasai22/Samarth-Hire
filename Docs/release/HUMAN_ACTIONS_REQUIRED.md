# Human actions required before launch

Written for: the product owner, who assigns each action. Engineering cannot do these alone: they
need a decision, an account, a payment, a legal sign-off, a physical device, or permission that
engineering does not have.

Date: 2026-12-06. Branch: `release/mvp-rc`.

**Owners:** **PO** product owner · **ENG** engineer · **OPS** operations · **FIN** finance ·
**LEG** legal · **TE** native Telugu reviewer.

**Blocks launch:** **Yes** = do not go live without it · **Pilot** = needed before real users at
any scale · **No** = can follow launch.

## 1. Do first (unblocks testing)

| # | Action | Owner | Why | Where | Evidence it is done | Depends on | Blocks launch |
|---|---|---|---|---|---|---|---|
| H-01 | **Apply the 5 pending migrations to the development project** (`20261205001200` … `20261206000400`). This session was not permitted to run `supabase db push`. | PO approves; ENG runs | Hosted dev lacks applicant tracking, admin operations, insights and integrations, so hosted journeys cannot run | `npx supabase db push --linked --dry-run`, then without `--dry-run` (`DATABASE_MIGRATIONS.md` §3) | `migration list` shows 35/35 on both sides; `scheduled_jobs_status()` lists six jobs | H-02 | **Yes** |
| H-02 | Confirm `sfxsorstymeppuheclem` ("Samarth APP", Tokyo) is the **development** project. The CLI labels its main branch "production". | PO | Only the development project may be changed | Supabase dashboard | Written confirmation | — | **Yes** |
| H-03 | Run the hosted end-to-end journeys (candidate, employer, Admin) with **synthetic** accounts. The previously blocked synthetic employer must **stay blocked**. | ENG + PO | Proves deployed parts work together | `QA_REPORT.md` §4 | Filled-in results table | H-01, a preview deployment | **Yes** |
| H-04 | Device testing: TalkBack (English and Telugu), largest font, dark theme, a low-end phone, CV upload after the storage-permission change | ENG or tester with phones | Cannot be automated here | `EMPLOYEE_APP_QUALITY.md` §2–3, `ANDROID_RELEASE.md` §8 | Checklist with phone models and results | Preview build | **Yes** |
| H-05 | Signed-in web accessibility checks (keyboard, screen reader, 200% zoom) | ENG or tester | axe covers signed-out pages only | `QA_REPORT.md` §5 | Checklist results | H-01 | Pilot |
| H-06 | Rotate the development service-role key if it was ever shared outside the hosting environment or `.env.local` | PO / ENG | Key hygiene | Supabase → API keys | Old key revoked | — | **Yes** if shared |

## 2. Business and legal decisions

Details for each are in `BUSINESS_AND_LEGAL_INPUTS_REQUIRED.md`.

| # | Action | Owner | Why | Where | Evidence it is done | Depends on | Blocks launch |
|---|---|---|---|---|---|---|---|
| H-10 | Payment gateway and merchant account (D-06): KYC, legal entity, who holds live keys | PO, FIN | No live payments without it | Razorpay | Activated account | Legal entity | **Yes** for paid posting |
| H-11 | **Written approval to build live payments**, then a reviewed code change adding the live provider and a ₹1 live test with refund | PO; ENG builds | Live mode is deliberately absent; production refuses `fake` | `INTEGRATIONS.md` §4 | Approval on record; merged PR; test receipt | H-10, H-13 | **Yes** for paid posting |
| H-12 | Prices, GST display, GST registration and invoice requirement (D-07); credit policies | FIN | Prices are provisional | Admin → Packages; settings | Approved price sheet | — | **Yes** |
| H-13 | Refund and cancellation policy (D-33) | FIN, LEG | Refunds are built but have no policy | `Docs/legal/drafts/REFUND_AND_CANCELLATION_POLICY.md` | Approved text, published URL | — | **Yes** |
| H-14 | Approve and publish the legal documents (D-44): candidate terms, employer terms, privacy notice (also in Telugu), CV sharing consent, Rewards terms, posting rules. Name a grievance officer. | LEG | All are drafts, **not legally approved** | `Docs/legal/drafts/`; then Admin → Settings → Policy links | Published https URLs entered in Settings | Legal entity details | **Yes** |
| H-15 | Data retention periods (D-45) | LEG, FIN | No automatic purge exists; the privacy notice must state periods | `RETENTION_MATRIX.md` | Approved matrix | — | **Yes** |
| H-16 | Launch localities and PIN codes (D-36) | OPS | Only active localities can be chosen | Production reference data script | Approved list | — | **Yes** |
| H-17 | Production reference data script (D-115), **without** `payments.fake_allowed` | ENG writes; OPS and FIN review | `seed.sql` is development-only | `DATABASE_MIGRATIONS.md` §5 | Reviewed script committed and run once | H-12, H-16 | **Yes** |
| H-18 | Samarth Rewards: amounts, budget, tax treatment (TDS/PAN), terms, launch with the app or later (D-67, D-74) | PO, FIN, LEG | Money paid to individuals | Settings; Rewards terms draft | Decision recorded | — | **Yes** if Rewards launches |
| H-19 | Support contact: monitored email, phone, hours | OPS | Employers see "not set up" today | Admin → Settings → Support contact | Shown on the employer Support page | — | **Yes** |
| H-20 | Telugu native-speaker review of all strings (D-70) and of the store listing | TE (PO arranges) | All Telugu is machine-drafted; approval must not be claimed without a real reviewer | `Docs/release/telugu-review/` (`pnpm i18n:review`) | Imported files; `pnpm i18n:check --strict` passes | — | **Yes** |
| H-21 | Admin idle timeout (D-96) | PO | Security setting | Supabase → Auth → Sessions | Setting screenshot | Production project | Pilot |

## 3. Accounts, infrastructure and providers

| # | Action | Owner | Why | Where | Evidence it is done | Depends on | Blocks launch |
|---|---|---|---|---|---|---|---|
| H-30 | **Create the production Supabase project.** Recommended region `ap-south-1` (Mumbai); the dev project is in Tokyo. Paid plan with **PITR**; `pg_cron` on. | PO (cost), ENG sets up | Production must be separate | Supabase | Project ref recorded; PITR on | — | **Yes** |
| H-31 | Hosted backup restore drill, and decide the recovery targets (D-25) | ENG; PO approves | No hosted recovery has been proven | `BACKUP_AND_RESTORE.md` §4–6 | Drill record with times | H-30 (or the dev project) | **Yes** |
| H-32 | Storage backup copy for CVs and logos | ENG; PO (account) | Database backups exclude files | `BACKUP_AND_RESTORE.md` §3 | First nightly copy and a test restore | H-30 | **Yes** |
| H-33 | Hosting account and plan (Vercel Pro for per-minute cron, or another Node host), project setup, environment variables | PO (cost), ENG | Deployment | `DEPLOYMENT.md` §2, `ENVIRONMENT_SETUP.md` | Preview and production projects exist | H-30 | **Yes** |
| H-34 | Domains and **production DNS** for the app and admin hosts; HSTS `includeSubDomains` / preload decision | PO | Engineering does not change production DNS | Registrar; `DEPLOYMENT.md` §3 | Both health URLs answer over https | H-33 | **Yes** |
| H-35 | Email provider, sending domain (SPF, DKIM, DMARC), API key; Supabase custom SMTP | PO chooses; ENG configures | Employer confirmation and reset emails; built-in mailer is for development only | `INTEGRATIONS.md` §1 | Test invitation delivered; `message_deliveries` row `sent` | H-34 | **Yes** |
| H-36 | SMS: DLT entity, sender header and OTP template; MSG91 account; Send SMS hook; remove test numbers in production | PO, OPS (DLT); ENG | Candidates sign in by OTP | `INTEGRATIONS.md` §2 | Real OTP received on the dev project | DLT approval (takes days) | **Yes** |
| H-37 | CAPTCHA on OTP requests (Turnstile or hCaptcha) and an SMS spend alert | PO decides; ENG builds | SMS pumping costs money (`SECURITY_REVIEW.md` R-2, R-3) | App sign-in + Supabase | Decision recorded; widget live or risk accepted in writing | H-36 | Recommended before SMS is on |
| H-38 | Firebase project, FCM key uploaded to EAS, `google-services.json` as an EAS file variable | PO (account), ENG | Push notifications | `ANDROID_RELEASE.md` §4 | Test push received on a preview build | — | Pilot |
| H-39 | Error reporting (Sentry-compatible) project and DSN for the portal, **and a separate Sentry project for the Android app** (EAS variables in `ENVIRONMENT_SETUP.md` §3); uptime monitor on both health URLs with phone alerts | PO (account), ENG | Find problems before users report them | `INTEGRATIONS.md` §5; `DEPLOYMENT.md` §5 | Test alert received | H-33 | **Yes** |
| H-40 | Production Admin account created with `scripts/bootstrap-admin.mjs`; TOTP enrolled; backup of the authenticator | PO, ENG | The console needs its one Admin (D-108, D-109) | Production project | Admin signs in with MFA | H-30 | **Yes** |
| H-41 | Razorpay webhook registered for production (test mode until H-11) | ENG | Orders become paid only by webhook | Razorpay dashboard | Test event delivered (200) | H-33, H-34 | **Yes** |
| H-42 | External penetration test | PO commissions | Internal review only so far (`SECURITY_REVIEW.md` R-1) | Vendor | Report and fixes | Staging environment | No (strongly advised) |

## 4. Google Play

| # | Action | Owner | Why | Where | Evidence it is done | Depends on | Blocks launch |
|---|---|---|---|---|---|---|---|
| H-50 | **Done 2026-12-11:** application ID `samarth.hire.app` confirmed (permanent once uploaded) (D-62) | PO | Cannot change later | `ANDROID_RELEASE.md` §1 | Confirmed in the release session | — | Done |
| H-51 | Google Play developer account (organisation), developer name, contact email | PO | Publishing | Play Console | Account verified | Legal entity | **Yes** |
| H-52 | **Approve creating the production signing credentials** (EAS upload key and Play App Signing) | PO | Not created without approval | `ANDROID_RELEASE.md` §5 | First production build signed | H-50, H-51 | **Yes** |
| H-53 | Store listing approval (English and Telugu), screenshots, feature graphic | PO; TE for Telugu | Draft only | `android/STORE_LISTING.md` | Listing saved in the Play Console | H-20 | **Yes** |
| H-54 | Data safety form, privacy policy URL, **account deletion web page**, content rating, target audience 18+ | LEG, PO | Google Play requirements | `android/DATA_SAFETY.md`, `ANDROID_RELEASE.md` §6 | Forms submitted | H-14 | **Yes** |
| H-55 | Reviewer access for Google (a review-only test number or account; never a real person's number) | PO, ENG | Play review needs to sign in | Play Console → App access | Instructions entered | H-36 | **Yes** |
| H-56 | Internal testing release and pre-launch report review | ENG, PO | First real install path | `ANDROID_RELEASE.md` §8 | Testers installed from Play | H-52 | **Yes** |

## 5. Already decided (for reference, no action)

- One Admin, web only (D-107, D-109). No Admin mobile app and no multi-admin.
- Payments in test mode only; live mode needs H-10 and H-11.
- Candidate database not sold or browsable (D-09).
