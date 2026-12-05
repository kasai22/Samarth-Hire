# Data retention matrix (proposal for Legal, D-45)

Written for: Legal and the product owner, to approve or change. **Nothing here is approved.**

**Today:** nothing is deleted automatically. Personal data is removed only through a deletion
request handled in the Admin console (D-113), or by the person changing their own profile. The
"Proposed" column is engineering's suggestion, based on what each record is used for. Statutory
periods marked "confirm" must be checked by Legal and Finance.

| Data | Where | Used for | Today | Proposed retention | Basis to confirm |
|---|---|---|---|---|---|
| Candidate account (mobile number, sign-in) | Supabase Auth, `profiles` | Sign-in, contact by employers the candidate applied to | Until deletion request | Until account deletion; inactive accounts reminded after 24 months, closed after 36 | Consent; DPDP purpose limitation |
| Candidate profile (name, area, education, experience, preferences, pay expectation) | `candidate_profiles`, `candidate_preferred_categories`, `saved_jobs`, `consents` | Matching, applications | Until deletion request | As account | Consent |
| CV file | Private storage bucket `candidate-files` (`candidate_files` rows) | Shared with employers the candidate applied to | Until replaced, removed or erased | Until removed or account deletion; old versions deleted on replace | Consent |
| Application snapshot (profile as shared when applying) | `applications.profile_snapshot` | The employer's view of the applicant | Until erasure (redacted to "Deleted candidate") | 12 months after the job closes, then redacted | Consent; employer's legitimate need (confirm) |
| Application status history | `application_status_history` | Candidate updates, employer pipeline | Kept | As the application | Contract |
| Employer internal notes and interviews | `application_notes`, `interviews` | Employer hiring workflow | Kept | 12 months after the job closes | Employer's purpose (confirm) |
| CV access log | `audit.data_access_log` | Accountability for each CV view | Kept | 3 years | Security, accountability (confirm) |
| Employer user and company records | `profiles`, `employer_profiles`, `companies`, `company_members`, `company_member_events`, `company_invitations` | Account, verification | Kept | Duration of account + 3 years | Contract; dispute handling |
| Company verification history and notes | `company_verification_events`, `moderation_notes` | Verification decisions | Kept | Duration of account + 3 years | Fraud prevention (confirm) |
| Job posts | `jobs`, `job_versions`, `job_revisions`, `job_status_history` | Listing, moderation, disputes | Kept | 3 years after closing | Moderation and dispute evidence |
| Orders, payments, receipts, refunds | `orders`, `order_items`, `payment_transactions`, `refunds`, `payment_events` | Accounting, tax, disputes | Kept (no personal card or UPI data stored) | **8 years** (confirm against Companies Act and GST rules) | Statutory |
| Post credits ledger | `post_credits`, `credit_ledger` | Balances, audit | Kept | As orders | Statutory |
| Referral and reward ledger | `referral_codes`, `referral_attributions`, `referral_flags`, `reward_ledger` | Rewards, fraud review | Kept, append-only | 8 years for paid amounts; referral links 2 years | Statutory (payouts), fraud |
| Payout UPI IDs | `payout_requests` | Paying rewards | Masked on erasure | Mask 90 days after payout is paid | Purpose ends at payment |
| Audit log | `audit.audit_log` | Security, accountability | Kept, append-only | 3 years (confirm) | Security; IT Act / CERT-In logging (confirm) |
| Reports and moderation | `reports`, `moderation_actions`, `moderation_notes` | Trust and safety | Kept | 3 years after resolution | Legitimate interest (confirm) |
| Privacy requests | `data_requests` | Proof of handling | Kept | 3 years after completion | Accountability |
| In-app notifications | `notifications` | Inbox | Kept | 12 months | Service |
| Push device tokens and queued pushes | `device_tokens`, `notification_outbox` | Sending pushes | Until sign-out, invalid, or erasure | Delete after 90 days unused | Service |
| Outbound message log (no addresses) | `message_deliveries` | Delivery troubleshooting | Kept | 12 months | Service |
| Product analytics events (no name or number) | `analytics_events`, `job_daily_stats` | Usage counts, job views | Kept | 24 months, then aggregate only | Legitimate interest (confirm) |
| Server logs | Hosting provider | Operations | Provider default | 30 days | Security |
| Error reports (redacted) | Error-reporting provider | Fixing faults | Provider default | 90 days | Security |
| Backups | Supabase | Recovery | Provider plan default (PITR or daily) | Per plan; erased data ages out of backups within the backup window, stated in the privacy notice | Security |

## To build once approved

A scheduled purge for the approved periods is **not built**, deliberately, until the periods are
approved (D-45). Once they are, it is a pg_cron job per row, plus a line in the privacy notice. Each
job deletes or redacts, writes an audit entry, and runs against a staging copy first.
