# External integrations

Written for: the engineer or operator who connects Samarth to its providers. This happens once the
product owner has chosen the providers and approved switching each one on.

**State on 2026-12-06:**
- Every integration is built and tested against stubs.
- **None is switched on.** Every environment defaults to `console`, which logs a redacted line and delivers nothing.
- Payments run on the fake provider or Razorpay **test mode** only.
- There is no live-payment code path.

The decisions and approvals each switch needs are in `HUMAN_ACTIONS_REQUIRED.md`.

| Integration | Variable | Built | Switched on | Needs before switching on |
|---|---|---|---|---|
| Transactional email (portal) | `EMAIL_PROVIDER=resend` | Yes | No | Provider choice, verified sending domain (SPF, DKIM, DMARC), API key |
| Auth email (sign-up confirm, password reset) | Supabase custom SMTP | Config only | No | Same provider's SMTP credentials, set in the Supabase dashboard |
| OTP SMS (candidate sign-in) | `SMS_PROVIDER=msg91` + Supabase Send SMS hook | Yes | No | DLT entity, sender header and OTP template approved, MSG91 account |
| Push (candidate app) | `PUSH_PROVIDER=expo` | Yes | No | FCM credentials uploaded to the EAS project, `google-services.json` |
| Payments | `PAYMENT_PROVIDER=razorpay_test` | Test mode | Test mode only | **Live mode is not in this build** (see §4) |
| Error reporting | `ERROR_REPORTER=sentry` | Yes | No | Sentry (or compatible) project and DSN, India data-residency check |
| Scheduler | `CRON_SECRET` | Yes | No | A scheduler calling the runner every minute |

## 1. Transactional email

- **Code:**
  - `apps/portal/src/server/adapters/email.ts` sends through the Resend HTTP API.
  - Bodies come only from the i18n templates `email.<template>` in `packages/i18n/messages`. Every value is HTML-escaped, and links must be https.
  - Retries reuse the message's dedupe key as Resend's `Idempotency-Key`, so a retry never sends twice.
- **Template in use:** `team_invitation`. While email is `console`, the employer UI shows the invitation link to copy instead of claiming it was sent (D-85).
- **Delivery record:** each send is recorded in `public.message_deliveries` with channel, template, provider, provider message id and status `sent` / `failed`. There is no address: the recipient is stored only as an HMAC keyed with the server secret.
  - Bounce and complaint webhooks are not connected yet. The `delivered` / `bounced` / `complained` statuses exist for that.
- **To switch on:**
  1. Choose the provider (Resend is implemented; Amazon SES in ap-south-1 and ZeptoMail are alternatives that need an adapter).
  2. Verify the sending domain and publish SPF, DKIM and DMARC (`p=quarantine` or stricter).
  3. Set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` and `EMAIL_FROM="Samarth Hire <no-reply@<domain>>"`. Optionally set `EMAIL_REPLY_TO` to the support mailbox.
  4. Send a team invitation to a test inbox. Confirm the link opens the invitation, and check that a `sent` row appears in `message_deliveries`.

### Supabase Auth email (custom SMTP)

Supabase's built-in mailer is rate-limited and meant only for development. Production employer
sign-up confirmation and password reset must use custom SMTP:

1. Supabase Dashboard → Authentication → Emails → SMTP Settings → enable custom SMTP.
2. Host `smtp.resend.com`, port 465, user `resend`, password = an API key with sending access only.
   Use sender `no-reply@<domain>` and sender name "Samarth Hire".
3. Raise Authentication → Rate Limits → email sent per hour to the expected volume.
4. Keep the templates' links pointing at the app host's `/auth/confirm` (PKCE). The admin host
   uses its own forgot-password page (D-108).
5. Test sign-up confirmation and password reset on the **development** project first.

## 2. SMS: candidate OTP (India, DLT)

Indian telecom rules (TRAI DLT) require a registered principal entity, a 6-letter sender header
and a registered template for every SMS.

- **Code:**
  - `server/adapters/sms.ts` sends through the MSG91 Flow API with a MSG91 template id per message template. Only Indian mobile numbers are accepted.
  - `app/api/v1/auth/send-sms/route.ts` is the Supabase **Send SMS hook**. Supabase generates the OTP and posts it here, signed with Standard Webhooks; the route verifies the signature and sends the DLT OTP template.
  - The OTP is never logged or stored, except for MSG91 widget sign-in (§2a), where it is kept server-side for at most 2 minutes and handed out once. Each SMS attempt is recorded in `message_deliveries` without the number.
- **Off by default:**
  - The route answers 503 unless `SEND_SMS_HOOK_SECRET` is set, and sends an SMS only with `SMS_PROVIDER=msg91`.
  - Local and development projects keep the database hook `sms_disabled_hook`, which refuses to send, plus fixed test numbers (`supabase/config.jsonc`). `pnpm auth:check` fails a production remote that would send without a real provider.
- **To switch on:**
  1. Business registers the principal entity and the sender header on a DLT portal (Jio, Vodafone Idea, Airtel or BSNL). Register the OTP template, for example: "{#var#} is your Samarth Hire sign-in code. Do not share it with anyone. - Samarth Hire" (wording must match exactly).
  2. In MSG91, create the flow template linked to that DLT template id, with variable `##otp##`.
  3. Set `SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_OTP_TEMPLATE_ID`, `SMS_SENDER_ID`, `SMS_DLT_ENTITY_ID` and `SMS_DLT_OTP_TEMPLATE_ID`.
  4. Supabase Dashboard → Authentication → Hooks → Send SMS → HTTP → `https://<app host>/api/v1/auth/send-sms`. Copy the generated secret into `SEND_SMS_HOOK_SECRET`.
  5. Test with one real number on the **development** project. Then remove test numbers from production.

## 2a. Candidate sign-in with the MSG91 OTP widget (D-119)

The Android app can let MSG91 send and check the sign-in code instead of Supabase. The app uses our
own phone and code screens with the widget SDK's custom-UI methods (`OTPWidget.sendOTP`,
`retryOTP`, `verifyOTP` from `@msg91comm/sendotp-react-native`; its native code is not linked).
Supabase still owns the account and issues the session.

- **Flow:**
  1. The app sends the code with MSG91 and checks it with MSG91, which returns an access token. When
     MSG91 verifies the number without a code (invisible verification), the app skips the code screen.
  2. `POST /api/v1/auth/msg91/arm` with `{ phone, accessToken }`. The portal checks the token with
     MSG91 (`POST https://control.msg91.com/api/v5/widget/verifyAccessToken`, `{ authkey, "access-token" }`).
     It continues only when MSG91 answers `type: "success"` **and** names the same number; otherwise it
     refuses (fail closed). It then arms a bridge for the number for 2 minutes. A token can arm once.
  3. The app calls Supabase `signInWithOtp` for the number. The Send SMS hook sees the armed bridge,
     keeps Supabase's OTP and sends no SMS.
  4. `POST /api/v1/auth/msg91/claim` with the same body returns that OTP once; the app signs in with
     Supabase `verifyOtp`. Sessions, refresh tokens and Supabase rate limits work as for SMS codes.
- **Code:** `apps/employee/src/lib/msg91.ts`, `apps/employee/src/lib/api.ts` (`sendOtp`, `resendOtp`,
  `verifyOtp`), `apps/portal/src/server/otp-bridge.ts`, `apps/portal/src/app/api/v1/auth/msg91/*`,
  migration `20261211000100_msg91_otp_bridge.sql` (`app.otp_bridge`, service role only).
- **Off by default:** the app uses Supabase SMS codes unless `EXPO_PUBLIC_MSG91_WIDGET_ID`,
  `EXPO_PUBLIC_MSG91_TOKEN_AUTH` and `EXPO_PUBLIC_API_URL` are all set (a release build fails if only
  some are). The portal routes answer 503 until `MSG91_AUTHKEY` and `SUPABASE_SERVICE_ROLE_KEY` are set.
- **To switch on:**
  1. MSG91 › OTP › Widgets: in the widget, turn **Mobile integration on** and **captcha off** (captcha
     is for websites). Keep the OTP length and resend time you want; the app reads them from the widget.
     Check the SMS template and sender the widget uses are DLT-registered as "Samarth Hire".
  2. MSG91 › OTP › Tokens: create or pick the widget token (`tokenAuth`).
  3. Portal: set `MSG91_AUTHKEY` (the account authkey; never in the app) and `SUPABASE_SERVICE_ROLE_KEY`.
     The Supabase HTTP Send SMS hook must point at `/api/v1/auth/send-sms` with `SEND_SMS_HOOK_SECRET`
     set; it needs no SMS provider for widget sign-ins.
  4. EAS environment (preview, production): `EXPO_PUBLIC_MSG91_WIDGET_ID`, `EXPO_PUBLIC_MSG91_TOKEN_AUTH`,
     `EXPO_PUBLIC_API_URL` (the portal's `https://` origin). Then build.
  5. Supabase › Authentication › Rate Limits: SMS sent per hour counts widget sign-ins too (no SMS is
     sent, but Supabase issues an OTP each time). Raise it above expected sign-ins per hour.
  6. Test (below), then let the Play reviewer in with MSG91's demo credentials (widget settings), which
     bypass the code for one number.
- **Test:** on the development project (its database hook supports the bridge), with a real number
  you own: enter it, receive MSG91's SMS, enter the code. The MSG91 panel › Logs shows every OTP. Wrong
  code → red cells; expired code or too many tries → banner and "Resend OTP" offered at once.

## 3. Push notifications (FCM via Expo)

- **Code:**
  - The candidate app registers an Expo push token. The database queues pushes in `notification_outbox`.
  - The scheduler's `push` task sends them through the Expo Push API (`server/adapters/expo-push.ts`), which forwards them to FCM with the credentials stored in the EAS project.
  - **No Firebase service-account key is in the app or the portal.**
- **To switch on:**
  1. Create the Firebase project and the Android app `samarth.hire.app`.
  2. Upload the FCM v1 service-account key to EAS (`eas credentials`, Android, push). It is stored by Expo, not in the repository.
  3. Store `google-services.json` as the EAS file variable `GOOGLE_SERVICES_JSON` for the preview and production environments.
  4. Set `PUSH_PROVIDER=expo` (and `EXPO_ACCESS_TOKEN` if enhanced push security is on) and the scheduler (§6).
- **Not yet done:** reading Expo push *receipts* (the second step that reports `DeviceNotRegistered` after delivery). Tickets are handled; receipts are a follow-up.

## 4. Payments (Razorpay)

- **Modes:**
  - `fake` (default) signs exactly like Razorpay and never moves money.
  - `razorpay_test` uses Razorpay test keys.
  - Environment validation refuses any key that is not `rzp_test_…`, and refuses `PAYMENT_PROVIDER` values other than these two, with an explicit message.
  - Production refuses to start with `fake` (D-106).
- **Live mode** is deliberately absent. Enabling it needs:
  1. the product owner's written approval;
  2. Razorpay KYC and activation;
  3. a reviewed code change adding a live provider and `rzp_live_` keys, behind a separate variable;
  4. the refund policy (D-33) and terms published.
  Live keys must never be pasted into chat, issues or the repository.
- **Webhook** `POST /api/v1/payments/webhook`:
  - It verifies the signature over the raw body, then stores the event idempotently by `x-razorpay-event-id`.
  - **Subscribe to:** `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed` and `refund.failed`.
  - Refund events are matched by our refund id (sent as `notes.samarth_refund_id`) or the gateway refund id. A wrong amount or gateway id is refused and alerts the Admin (`payment_process_refund_event`).
- **Refunds:** requested and approved by the Admin (D-114). The gateway call happens only after approval, and money is recorded as returned only when the gateway says `processed`.
- **Reconciliation** (scheduler tasks):
  - `payments`: orders flagged `webhook_delayed` are checked with Razorpay, and any capture found goes through the same event path (event id `reconcile:<payment id>`).
  - `refunds`: refunds the gateway accepted but has not confirmed for 15 minutes are checked and finished.
  - Both are idempotent.
- **Checkout CSP:** the app host allows `checkout.razorpay.com` and `api.razorpay.com` (scripts via `strict-dynamic`, frames, connections). The admin host allows no frames.

## 5. Error reporting

- **Code:** `server/adapters/sentry.ts` sends events to any Sentry-compatible endpoint through the HTTP envelope API, without the SDK. Every unhandled server error is reported through Next's `onRequestError` (`src/instrumentation.ts`), with only the route, method and kind attached. Scheduler task failures are reported too.
- **Redaction:**
  - Messages, stack paths and context pass through `lib/redact.ts`, which removes OTPs, tokens, phone numbers, emails, names and keys.
  - Request headers, cookies, bodies and query strings are never attached.
  - At most 30 events a minute are sent; reporting never throws.
- **To switch on:** create the project (check where the provider stores data; prefer an EU or India region if offered). Then set `ERROR_REPORTER=sentry`, `SENTRY_DSN` and `SENTRY_ENVIRONMENT` (`preview` / `production`).
- **Android app** (`apps/employee/src/lib/crash-reporting.ts`, Sentry React Native SDK):
  - **Off** until the build has `EXPO_PUBLIC_SENTRY_DSN`, and never in a Metro development session.
    Use the Play Console's Android vitals until then.
  - **Reports:** JavaScript errors and native (Java/NDK) crashes, plus render errors caught by the
    "Something went wrong" screens.
  - **Never sent:** user, IP address, request data, screenshots, view hierarchy, touch breadcrumbs,
    tracing and console logs.
  - **Redacted** with the same rules as the portal plus UPI IDs and 6-digit numbers (`lib/redact.ts`):
    messages, exception values and breadcrumbs. Network breadcrumbs keep only the path; Storage
    object paths (user id, CV file name) are cut. The phone's name is removed.
  - **To switch on:**
    1. Create a **separate** Sentry project for the app (React Native). Choose the data region first.
    2. In the EAS `preview` and `production` environments, set `EXPO_PUBLIC_SENTRY_DSN`.
    3. For readable stack traces, also set `SENTRY_ORG` and `SENTRY_PROJECT` (and `SENTRY_URL` for a
       non-US region), plus `SENTRY_AUTH_TOKEN` as a **secret**. This enables the build plugin, which
       uploads source maps and native symbols.
    4. Make a new build: the DSN is read at build time.
    5. Check a test crash arrives with no personal data in it.
  - **Data safety form:** add "Crash logs" and "Diagnostics" (`android/DATA_SAFETY.md`).

## 6. Scheduler

- **Database jobs** run inside Postgres on **pg_cron**, created by the migrations:
  - job expiry and order expiry: every 5 minutes;
  - delayed-webhook flags: every 10 minutes;
  - reward unlocks: hourly;
  - credit policies: daily at 03:30 UTC;
  - job alerts: daily at 04:00 UTC.
  - Confirm on the hosted project that `pg_cron` is enabled and that these six jobs exist.
- **Portal jobs:** `GET|POST /api/v1/internal/run-jobs` with `Authorization: Bearer $CRON_SECRET` (at least 32 random characters).
  - It runs `push`, `payments`, `refunds` and `cron` (pg_cron health). `?task=<name>` runs one task.
  - It answers 200 when each task is `ok` or `not_configured`, and 500 if any failed, so the scheduler shows failures.
  - Without the secret it is a 404.
- **Call it every minute** with one of:
  - Vercel Cron (`apps/portal/vercel.json`, Phase 7). Vercel sends `Authorization: Bearer $CRON_SECRET` when `CRON_SECRET` is set.
  - pg_cron with `pg_net` (`net.http_post`).
  - Any external scheduler.

## 7. Content-Security-Policy

`src/proxy.ts` sets a per-request policy built by `src/lib/csp.ts`:
- scripts: `'self' 'nonce-…' 'strict-dynamic'`;
- styles: `'self' 'unsafe-inline'`, because React renders `style=""` attributes;
- images, connections and websockets: self plus the Supabase project (and Razorpay on the app host);
- `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`;
- `upgrade-insecure-requests` on https.

The browser tests check that both hosts send it and that pages run with no violations. The app
also sends `Strict-Transport-Security: max-age=63072000` (two years) on every response; browsers
ignore it over plain http. Adding `includeSubDomains` or `preload` is a domain-owner decision (see
`DEPLOYMENT.md`).
