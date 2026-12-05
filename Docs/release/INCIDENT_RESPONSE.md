# Incident response guide

Written for: whoever is on call for Samarth (at launch, the engineer and the owner), and the Admin
who often notices problems first.

## 1. Severity

| Level | Examples | Response |
|---|---|---|
| **SEV-1** | Personal data exposed or suspected exposed; money taken without a job published, at scale; sign-in down for everyone; admin console compromised | Start now, any hour. Owner informed immediately. |
| **SEV-2** | Checkout failing; job search down in the app; OTP SMS not arriving; scheduler failing (jobs not expiring, pushes not sent) | Within 1 hour, during the day |
| **SEV-3** | One employer or candidate affected; a page error with a workaround; slow pages | Next working day |

If in doubt, treat it as the higher level.

## 2. First 15 minutes

1. **Write down** the time, what was seen and by whom, in a new incident note (shared document or
   issue, **without** personal data, keys or OTPs).
2. **Check:**
   - both `/api/health` URLs;
   - the error reporter;
   - hosting function logs (they carry a request id, also stored in `audit_log.request_id`);
   - the Supabase status page and project logs;
   - run-jobs output;
   - the Razorpay dashboard for payment issues.
3. **Did a release happen in the last few hours?** If yes and the symptoms fit, roll it back now
   (`ROLLBACK.md` §2). Investigate afterwards.
4. **Contain** with the switches in §3.

## 3. Containment switches

| Problem | Switch | Where |
|---|---|---|
| A bad release | Instant rollback | Hosting (`ROLLBACK.md`) |
| A harmful job or employer | Suspend or remove the job; suspend the company | Admin → Jobs / Employers (reason required, audited) |
| A harmful candidate account | Suspend the account | Admin → Candidates |
| Checkout misbehaving | Turn off "purchasable" on the affected packages (existing credits still work) | Admin → Packages |
| Mass sign-up or SMS abuse | Turn off new sign-ups (existing users can still sign in); lower the SMS rate limit | Supabase → Authentication → Sign in / Providers; Rate limits |
| SMS cost running away | Disable the Send SMS hook, or pause the MSG91 account | Supabase → Auth → Hooks; MSG91 |
| Scheduler doing damage | Remove `CRON_SECRET` (run-jobs becomes 404); unschedule a pg_cron job with `select cron.unschedule('samarth-…')` | Hosting variables; SQL editor |
| A leaked secret | Rotate it (§4) | Provider dashboards |
| Compromised Admin account | Reset the Admin's password and MFA factor; sign out all sessions | Supabase → Authentication → Users |

## 4. Leaked or suspected leaked secret

Rotate first, investigate second:

| Secret | Rotate at | Then |
|---|---|---|
| Supabase service-role / secret key | Supabase → Project Settings → API keys (create a new secret key, then revoke the old) | Update `SUPABASE_SERVICE_ROLE_KEY`, redeploy |
| Razorpay key secret or webhook secret | Razorpay dashboard | Update the variable, redeploy, send a test webhook |
| `CRON_SECRET` | Generate a new one | Update the hosting variable (Vercel sends the new one automatically) |
| `SEND_SMS_HOOK_SECRET` | Supabase → Auth → Hooks (regenerate) | Update the variable, redeploy, test one OTP |
| Resend, MSG91, Expo, Sentry keys | Each provider | Update, redeploy |

Then check the provider's logs for use of the old secret.

## 5. Personal data incidents (SEV-1)

A personal data breach includes any unauthorised access to candidate or employer data, such as an
RLS mistake, a leaked export or a compromised account.

1. Contain (§3, §4).
2. Work out what data, whose, how many people, and over what period. The audit log and
   `audit.data_access_log` show who viewed which candidate profiles and CVs.
3. **Tell the owner and Legal immediately.** Indian law sets reporting duties with short deadlines:
   - the DPDP Act 2023 and Rules: notify the Data Protection Board and the affected people;
   - CERT-In directions: report certain cyber incidents within 6 hours of noticing them.
   **Legal confirms which apply and the exact timelines.** Engineering does not send these notices
   but provides the facts quickly.
4. Keep evidence: do not delete logs or accounts involved. Export the relevant audit entries.

## 6. Payment incidents

Follow `Docs/runbooks/PAYMENT_EXCEPTIONS.md`. Nothing is refunded automatically. Money is marked
paid only by a signed webhook, so a broken checkout page cannot mark an unpaid order as paid.

## 7. Communication

- **Employers:** banner or email from the support address; for a single employer, a direct reply.
  Say what happened, what they need to do (often nothing), and when it will be fixed.
- **Candidates:** in-app notification or SMS only for SEV-1 or a long outage.
- Never share another user's data, internal error text or keys in any message.

## 8. Closing an incident

Within two working days, write the incident note. No blame; the aim is the fix.
1. Timeline.
2. Impact (who, how many, how long).
3. Root cause.
4. What fixed it.
5. **The test or alert added so it cannot recur.**
6. Follow-up actions with owners.
