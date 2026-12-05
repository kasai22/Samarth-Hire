# Data request runbook (access, correction, deletion)

Written for: the Samarth Admin, who handles personal-data requests under India's Digital Personal
Data Protection Act. Legal sets the final deadlines and wording (D-45, D-113).

## Where requests come from

- **From the app:** the candidate taps Profile → Delete account. Their identity is already proven by
  the OTP sign-in to that number, and the request is recorded with that fact.
- **By email, phone or letter:** the Admin records it (Admin → Candidates → candidate → "Record a
  request received outside the app": deletion, correction or copy of data, with a note). The identity check starts as
  "not verified".

Each request gets a due date: received date plus `privacy.request_due_days` (30 days, a placeholder
until Legal confirms). The queue shows each request's due date. **Never let a request pass its due
date.**

## Workflow (Admin → Data requests)

1. **Start** the request.
2. **Verify identity:**
   - App requests are already verified by sign-in.
   - Email or phone requests: call the number on the account from Samarth's phone and confirm, or
     have them sign in to the app and request there. Record the method.
   - If verification fails, choose **Identity failed** with a note and tell the requester how to
     prove it. Never act on an unverified request.
3. Do the work for the request type (below).
4. **Complete** (or **Reject** with the legal reason, such as an open payout or a legal hold, as
   advised by Legal). A note is required.

### Access (export)

Use **Download data copy** on the request page. It is a JSON file of every personal field Samarth
holds about the person. The download is logged. Send it
only to the verified person, through a channel Legal approves (for example a password-protected
file with the password sent by SMS). Delete your local copy afterwards.

### Correction

Most fields can be corrected by the candidate in the app. If they cannot (for example a name on a
submitted application, which is a frozen snapshot), explain this and record the outcome. Snapshots
are not rewritten.

### Deletion (erasure)

1. Open the request and press **Erase candidate data** (a confirmation is required).
2. It runs in steps and can be pressed again safely if one step fails:
   1. profile fields, preferences, saved jobs, device tokens, notifications and the referral code
      are cleared;
   2. application snapshots become "Deleted candidate";
   3. payout UPI IDs are masked;
   4. CV files are deleted from storage;
   5. the sign-in is removed, which frees the phone number.
3. The request can be **completed only after erasure has finished**. Suspending or blocking the
   account does not complete it.
4. **Refused while a reward payout is open:** pay or reject the payout first (`ADMIN_OPERATIONS.md`).

**Kept after erasure, without personal details:** application rows that employers acted on, ledger
amounts, audit entries, and payment and invoice records (Finance and Legal set how long,
`RETENTION_MATRIX.md`).

**Backups:** erased data remains in database backups until they age out (7 days on daily backups,
or the PITR window). The privacy notice says so. After a database restore, every erasure completed
after the restore point must be done again (`BACKUP_AND_RESTORE.md` §5).

## Employer data

Employer account deletion is not self-service in the MVP. Record the request, verify the person is
the account holder (sign-in email), and ask the engineer. Company records tied to payments are kept
for the statutory period that Finance confirms.

## Never

- Delete data outside this workflow (for example directly in the database), except as part of a
  documented incident fix.
- Send personal data to an email address other than the verified one.
- Discuss one person's data with anyone else, including their employer.
