# Business and legal inputs required before launch

Written for: the product owner, and the business, finance, legal and operations people they bring in.

The software is built so that each of these answers can be entered as a setting or a document link
without a new release, unless the row says otherwise. Engineering has **not** decided any of them.
Where the build uses a placeholder, the placeholder is named so it is not mistaken for a decision.

**Legend:** **Blocks launch** = Samarth should not go live until it is answered. "Where it goes" =
the place the answer is entered once given.

## Summary

| # | Decision | Owner | Blocks launch | Placeholder in the build today |
|---|---|---|---|---|
| D-06 | Payment gateway and merchant account | Finance | **Yes** | Razorpay **test mode** only; no merchant account |
| D-07 | Price display, GST and invoices | Finance | **Yes** | Prices exclusive of 18% GST; payment *receipt*, not a GST tax invoice |
| D-33 | Refund and cancellation policy | Finance, Legal | **Yes** | Refund mechanism built; no published policy |
| D-36 | Launch localities and PIN codes (Visakhapatnam) | Operations | **Yes** | Development list "requires Ops confirmation" |
| D-44 | Legal documents | Legal | **Yes** | Drafts in `Docs/legal/drafts/` (not approved) |
| D-45 | Data retention periods | Legal, Product | **Yes** | No automatic deletion; matrix proposed in `RETENTION_MATRIX.md` |
| D-62 | Android application ID | Product | **Yes** (before first Play upload) | `com.samarthapp.employee` |
| D-67 / D-74 | Samarth Rewards: terms, budget, tax | Business, Finance, Legal | **Yes**, if the programme launches with the app | ₹20 per referral, ₹100 per 5 (settings) |
| D-96 | Admin session idle timeout | Security | No (go-live setting) | Supabase default session settings |
| D-70 | Telugu native-speaker review | Product (arrange reviewer) | **Yes** | Machine drafts; package in `Docs/release/telugu-review/` |
| D-115 | Production reference data | Operations, Business | **Yes** | Loaded from `seed.sql` in development only |
| — | Support contact | Operations | **Yes** | "Support contact not set up yet" shown to employers |
| — | Provider choices (email, SMS, error reporting) | Product, Finance | **Yes** for email and SMS | All `console`; see `INTEGRATIONS.md` |

## D-06: Payment gateway

- **Question:** Which gateway (Razorpay is built; Cashfree would need an adapter), and under which legal entity is the merchant account opened?
- **Needed:**
  - merchant KYC completed;
  - written approval to switch to live mode;
  - a decision on who holds the live keys.
  - Live keys must never be sent in chat or email; they are entered directly into the hosting environment.
- **Engineering effort after the answer:** a reviewed change adding the live provider (deliberately not in this build), then a ₹1 live test with immediate refund, approved in writing.

## D-07: Price display, GST and invoices

- **Proposed prices** (provisional, per the brief): see `PRICING_AND_TAX.md`. In summary, a standard post is ₹399, the featured add-on ₹199 and the five-post bundle ₹1,499, each **plus 18% GST**.
- **Questions:**
  1. Are prices shown exclusive of GST (as built: "₹399 + GST") or inclusive?
  2. Is Samarth registered for GST? If so: GSTIN, legal name, address, SAC code (Finance to confirm) and the invoice number series.
  3. Is a GST-compliant tax invoice required at launch, or is the current payment receipt acceptable until registration?
  4. The bundle's five credits are valid 180 days. Should unused credits expire, be transferable, or be refundable? These are the settings `credits.expiry_policy`, `credits.transfer_policy` and `credits.unused_refund_policy`. All three are currently `pending_approval`, and expiry is not enforced.
- **Where it goes:** Admin console, Packages (prices, tax mode and rate); settings for credit policies. A tax-invoice series needs a small engineering change once the details exist.

## D-33: Refund and cancellation policy

- **Built:** only the Admin can refund, with a reason, after a separate approval step. Partial refunds are allowed up to the amount paid, and used or unused credits can be taken back. A refund never unpublishes a job automatically (D-114).
- **Questions:**
  1. When is a refund given? Examples: a job rejected by moderation before going live, a duplicate payment, a technical failure, or a change of mind within N hours of purchase.
  2. Full or partial, and is GST refunded too?
  3. Turnaround promise.
  4. What happens to a live job when its order is refunded?
- **Where it goes:** the refund policy page (the draft is `Docs/legal/drafts/REFUND_AND_CANCELLATION_POLICY.md`), linked from Settings → policy links. The admin refund reasons follow the policy.

## D-36: Launch localities

- **Question:** the exact list of localities and PIN codes served at launch in Visakhapatnam.
- **Built:** only active localities can be chosen for jobs, companies and candidate profiles. The development list is marked "requires Ops confirmation".
- **Where it goes:** the reference data load for production (D-115). It is a SQL file reviewed by Operations; there is no in-console taxonomy editor in the MVP (D-112).

## D-44: Legal documents

Drafts written from what the software actually does are in `Docs/legal/drafts/`. Every one is
marked **DRAFT, NOT LEGALLY APPROVED**. Legal must review and complete them, in particular against
India's Digital Personal Data Protection Act 2023, the DPDP Rules, and the IT Act and Intermediary
Guidelines.

| Document | Draft | Shown where |
|---|---|---|
| Candidate terms of use | `CANDIDATE_TERMS.md` | App: Help, sign-up |
| Employer terms of service | `EMPLOYER_TERMS.md` | Portal: sign-up, checkout |
| Privacy notice (candidates and employers) | `PRIVACY_NOTICE.md` | App: Privacy; portal footer |
| Refund and cancellation policy | `REFUND_AND_CANCELLATION_POLICY.md` | Portal: checkout, billing |
| CV and profile sharing consent | `CV_AND_PROFILE_SHARING_CONSENT.md` | App: apply sheet (notice `v1`), CV upload |
| Samarth Rewards terms | `REFERRAL_PROGRAMME_TERMS.md` | App: Rewards |
| Job posting rules and prohibited content | `JOB_POSTING_RULES.md` | Portal: post a job; moderation reasons |

- **Needed from Legal:**
  - the legal entity name, registered address and CIN;
  - a grievance officer (name, email, response times);
  - governing law and jurisdiction (Visakhapatnam courts?);
  - whether Telugu versions of the notices are required (Telugu is a scheduled language). The privacy notice must be available in Telugu.
- **Where it goes:** publish the approved texts at stable https URLs, then Admin console → Settings → Policy links (privacy, terms, employer_terms, refunds).
- Changing the wording of the in-app apply notice needs a new notice version (`applications.sharing_notice_version`), so consent records keep the version each candidate saw.

## D-45: Data retention

- **Question:** how long each kind of data is kept after an account closes, a job ends or a payment is made.
- **Built:** deletion requests are handled through the Admin data-request queue (D-113). There is **no automatic purge**.
- **Proposal for Legal to accept or change:** `RETENTION_MATRIX.md`. Tax and accounting records have statutory minimums that Finance must confirm.

## D-62: Android application ID

- **Question:** confirm `com.samarthapp.employee`. It is **permanent** once the app is on Google Play.
- **Also confirm:** the Play developer account owner, which organisation's name appears as the developer, and the contact email and privacy-policy URL for the listing.

## D-67 / D-74: Samarth Rewards (referral programme)

- **Model as built (settings, changeable without a release):**
  - ₹20 per eligible referral (the friend verifies their number and completes the mandatory profile; it does not require a hire);
  - unlocked in blocks of 5 (₹100) after a 7-day hold;
  - minimum payout ₹100;
  - at most 50 eligible referrals per referrer per month (₹1,000);
  - fraud holds on bursts (5 in 24 hours) and clusters (4 with the same PIN in 7 days);
  - payout by UPI only, approved and paid manually by Samarth, and shown as paid only after Samarth records it.
- **Questions:**
  1. Approve the amounts and caps, or change them.
  2. Total programme budget and end date (or open-ended?). There is no global budget cap in the build: a per-referrer monthly cap exists, and a global cap needs a small change if wanted.
  3. Tax treatment of payouts to individuals (TDS applicability and PAN collection thresholds): Finance or a tax adviser.
  4. Programme terms (draft: `REFERRAL_PROGRAMME_TERMS.md`), including the right to withhold rewards for fraud and to end the programme.
  5. Whether the programme launches with the app or later. If later, hiding the Rewards tab and referral step needs a small feature-flag change (not built).

## D-96: Admin idle timeout

- **Question:** how long an idle Admin session lasts (suggested: 30 minutes idle, 12 hours maximum).
- **Where it goes:** Supabase Dashboard → Authentication → Sessions (time-box and inactivity timeout). These settings are project-wide, so check the effect on employer sessions too.

## D-70: Telugu review

The package is `Docs/release/telugu-review/`: 586 candidate-app and shared strings (P1) and 933
employer-portal strings (P2). It needs a named native Telugu reviewer. Nothing is marked reviewed
until their file is imported.

## D-115: Production reference data

Taxonomies (sectors, categories, skills, education, report and moderation reasons), packages and
settings are loaded by `supabase/seed.sql` in development. Production needs a reviewed reference
data script with:
- the confirmed localities (D-36);
- the confirmed prices (D-07);
- **without** the development-only line `payments.fake_allowed = true`.

The steps are in `DATABASE_MIGRATIONS.md`.

## Support contact

Operations to provide a monitored support email and phone number, and support hours. Enter them in
Admin console → Settings → Support contact (or `SUPPORT_EMAIL` / `SUPPORT_PHONE` /
`SUPPORT_HOURS` for the deployment). Until then the employer Support page says the contact is not set up.

## Provider choices

| Need | Built for | Alternatives | Decision needed |
|---|---|---|---|
| Transactional email and auth SMTP | Resend | Amazon SES (Mumbai region), ZeptoMail | Provider; sending domain |
| OTP SMS with DLT | MSG91 | Twilio and others with an Indian DLT route | Provider; DLT registration (sender header, templates) |
| Error reporting | Sentry-compatible | Self-hosted GlitchTip | Provider and data region |
| Hosting (portal) | Vercel-compatible Next.js | Any Node 24 host | Account owner; region (Mumbai, `bom1`, if available) |
