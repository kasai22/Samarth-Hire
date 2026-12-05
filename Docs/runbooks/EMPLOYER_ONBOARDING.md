# Employer onboarding runbook

Written for: the Samarth Admin and support staff helping a new employer get started.

## How an employer joins (self-service)

1. **Register** on the app host (`/register`): full name, mobile number, work email, password (at
   least 10 characters, letters and digits, entered twice) and acceptance of the employer terms.
2. **Confirm the email** from the link Supabase sends. Until custom SMTP is on (`INTEGRATIONS.md`
   §1), confirmation emails are rate-limited; see "Common problems".
3. **Create the company** (setup): company and legal name, sector, locality, address and PIN code,
   contact person, email and phone, and optionally GSTIN or registration number, website,
   description and logo. The person who creates it becomes the **Company Owner**. They can then
   **Request verification**.
4. **Post a job**: create a draft, choose a package (standard post, optional featured add-on, or the
   five-post bundle), pay (test mode only until live payments are approved), and the job goes live.
   Verification does **not** block posting or paying (D-79).
5. **Invite the team** (optional): HR Administrator, Recruiter, Hiring Manager or Finance (D-76).
   Invitation links expire. While email is `console`, the inviter copies the link from the screen.

## Verification (Admin → Employers)

Verification earns the **Verified** badge on the company's jobs. It is a trust signal, not a gate.

| State | Meaning | Admin action |
|---|---|---|
| Not submitted | Company created, verification not requested | None |
| Submitted | The employer asked to be verified | **Start review** |
| Under review | The Admin is checking | **Verify**, **Reject** (reason), or **Request information** (reason) |
| Information requested | Waiting for the employer | When they reply, start the review again |
| Verified | Badge shown | Suspend the company if needed (separate action) |
| Rejected | No badge; the employer can still post | The employer can correct details and ask again |

**What to check before verifying** (there is no document upload in the MVP, D-35):
- the company exists: GST number lookup, company registry, website or a physical shop listing;
- the contact person can be reached on the number given, from Samarth's own phone;
- the locality and address are real and in the launch area;
- the jobs are genuine (no fees charged to candidates, no prohibited content per
  `JOB_POSTING_RULES.md`).

Write what was checked in the verification reason or an internal note (Admin → Employers →
company → Notes). Notes are admin-only and permanent.

## Common problems

| Problem | Fix |
|---|---|
| "I didn't get the confirmation email" | Check spam. They can request another from the sign-in page (cooldown 60 s). If custom SMTP is not on yet, the built-in mailer allows only a few emails per hour across the whole project. Switch SMTP on before launch. |
| Email link "expired" | Links are single-use and time-limited. The sign-in page explains and offers a new one. |
| Forgot password | `/forgot-password` on the app host |
| Wrong person is Owner | The current Owner uses Team → **Make owner** on another member (they become HR Administrator). The Admin cannot reassign ownership in the MVP. |
| Payment taken but job not live | `PAYMENT_EXCEPTIONS.md` |
| Employer wants to see candidate profiles without applications | Not offered: employers see candidates **only** when they apply (D-09). The database package is not sold. |

## Suspending an employer

Admin → Employers → company → **Suspend** (reason required). While suspended:
- the company's jobs disappear from search;
- applicant access is blocked (D-50);
- billing stays visible to those with billing access.

**Reactivate** restores access. Both actions are audited.
