# Moderation runbook

Written for: the Samarth Admin, who moderates jobs, employers and candidate accounts.

The rules employers agree to are in `Docs/legal/drafts/JOB_POSTING_RULES.md` (draft until Legal
approves it). Moderation reasons come from the reference list loaded with the data.

## 1. Reports (Admin → Reports)

Candidates can report a job from the app: a reason, plus optional text.

| Step | Action | When |
|---|---|---|
| New | **Investigate** | Within one working day. Same day for safety reports (fees demanded, harassment, fraud). |
| Investigating | **Resolve** (with the action taken), **Dismiss** (nothing wrong, with a note) or **Escalate** (needs the owner or Legal) | |
| Resolved or dismissed | **Reopen** if new information arrives | |

When the report leads to action against the job or company, choose the report in the moderation
form, so the report records how it was resolved.

## 2. Jobs (Admin → Jobs)

| Action | Effect | Use when |
|---|---|---|
| **Suspend** | Hidden from candidates while it is reviewed | Needs a fix, or under investigation |
| **Remove** | Permanently taken down | Clear breach: fees charged to candidates, fake job, discriminatory requirements, illegal work |
| **Reinstate** | Back to live | After a suspension that was resolved |

Each needs a moderation reason code and a note. The employer gets a notification and a standard
message ("hidden while Samarth reviews it" or "removed for breaking the posting rules"). They do
**not** see your note, so explain specifics through support if needed.

**Always remove:** jobs asking candidates to pay anything (registration, training, deposit);
fraudulent "work from home" schemes; adult content; jobs for minors; discriminatory requirements
not justified by law.

## 3. Live job edits (Admin → Job edits, D-98)

Changes to a live job wait for review, so the job cannot turn into something else after candidates
have applied. The approved version stays live until a decision, **except an address change**: that
takes the listing offline until you decide. Changes the employer marks as minor corrections
(spelling, punctuation, formatting) go live at once. They are listed under "Minor corrections" so
you can check that they really are minor.

| Decision | Effect |
|---|---|
| **Approve** | The edit goes live |
| **Reject** (reason) | The edit is dropped; the employer sees the reason |
| **Ask the employer** (question) | The employer sees the question and can edit or withdraw the change |

Fields locked once applications exist (D-16) cannot be changed at all. The employer must close the
job and post a new one.

## 4. Accounts

- **Candidate:** Admin → Candidates → **Suspend** (reason). A suspended candidate cannot browse or
  apply. **Reactivate** restores access. Opening a candidate's profile is logged with your reason;
  open only what you need.
- **Employer company:** see `EMPLOYER_ONBOARDING.md` → "Suspending an employer".
- Suspension is never a substitute for a deletion request (`DATA_REQUESTS.md`).

## 5. Records

- Write an internal note on the job, company or candidate for anything a future reviewer needs to
  know. Notes are admin-only and permanent; never put more personal data in them than needed.
- The audit log keeps every action with the reason.
- If a report suggests a crime (fraud, trafficking, harassment), escalate to the owner the same day.
  Legal decides on reporting to the police.
