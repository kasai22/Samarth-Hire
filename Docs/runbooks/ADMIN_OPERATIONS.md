# Admin operations runbook

Written for: the Samarth Admin who runs the admin console day to day.

## Access

- The admin console is on its own host (`https://<admin host>`), not the employer app.
- Sign-in needs the password **and** a TOTP code from an authenticator app (MFA). Without MFA,
  nothing in the console loads.
- There is one Admin account (D-111). Keep the authenticator backed up (a second device, or the
  recovery process with the engineer). If the phone is lost, the engineer resets the MFA factor in
  Supabase → Authentication → Users after confirming identity by phone.
- Every write needs a reason and is recorded in the audit log with time and request id.

## Daily routine (about 20 minutes)

| Order | Screen | What to do |
|---|---|---|
| 1 | Dashboard | Look for spikes: new reports, payment exceptions, refunds waiting, data requests near their due date |
| 2 | Reports | Triage new reports (`MODERATION.md`) |
| 3 | Job edits | Review live-job edits waiting for approval (`MODERATION.md`) |
| 4 | Employers | Start or finish verification reviews (`EMPLOYER_ONBOARDING.md`) |
| 5 | Orders → exceptions | Resolve payment exceptions (`PAYMENT_EXCEPTIONS.md`) |
| 6 | Refunds | Approve or reject requested refunds; retry failed ones |
| 7 | Rewards | Review held referrals; approve and pay payouts (below) |
| 8 | Data requests | Move each request forward; none may pass its due date (`DATA_REQUESTS.md`) |

## Weekly

- Audit log: filter by your own actions for the week and check nothing unexpected appears.
- Check that run-jobs and the pg_cron jobs ran (the engineer's monitoring alerts on failures; a
  quick look at the dashboard counts is enough for the Admin).
- Look at jobs about to expire and employers with many rejected applicants. These are quality
  signals; no action is required.

## Rewards (Samarth Rewards)

- **Held referrals:** the system holds referrals that look like fraud: 5 in 24 hours from one code,
  or 4 with the same PIN code in 7 days, or above the monthly cap.
  - **Clear** credits the reward.
  - **Confirm** (the hold was right) rejects it.
  - Both need a note.
- **Payout requests** (UPI):
  1. **Approve** (or **Reject** with a note; the amount returns to the candidate's balance).
  2. Pay the UPI ID from Samarth's bank account, outside the app.
  3. **Mark paid** with the bank's transaction reference.
  The candidate sees "paid" only after step 3. Never mark paid before the money has left.
- Tax treatment of payouts (TDS, PAN) is pending Finance (D-74). Until decided, follow Finance's
  instructions on payout limits.

## Settings

- **Policy links:** https URLs of the approved legal documents (privacy, terms, employer terms,
  refunds, referral terms). Only after Legal approval.
- **Support contact:** email, phone and hours shown to employers.
- **Packages:** prices, GST rate, validity, and whether a package is active and purchasable. A price
  change applies to new orders only. Turning off "purchasable" stops new purchases but keeps existing
  credits usable.

## What the Admin cannot do (by design)

- See or export candidates in bulk; open a candidate's profile or CV without a reason (each view is
  logged).
- Change an order to "paid". Only a signed payment webhook can.
- Refund without a separate approval step, or refund more than was paid.
- Edit reference data such as localities and categories in the console. That is a reviewed
  migration (D-112).
