# Google Play data safety form: preparation

Written for: the owner and Legal, who submit the form in the Play Console. It must agree with the
privacy notice (D-44).

**Draft:** it describes what the code does on 2026-12-06. Legal decides the final answers, in
particular whether sending a candidate's details to an employer **when the candidate applies**
counts as "sharing" in Google's terms. Google exempts transfers a user starts themselves and
expects. This draft answers "shared" to be safe.

## Overview answers

| Question | Answer | Basis |
|---|---|---|
| Does the app collect or share any of the required user data types? | Yes | Below |
| Is all user data encrypted in transit? | Yes | All traffic is https (Supabase; with MSG91 widget sign-in also MSG91 and the portal, D-119); there are no http endpoints |
| Do you provide a way for users to request that their data is deleted? | Yes | In-app: Profile → Delete account (goes to the Admin's data-request queue, D-113). Plus the web deletion page Google requires (`ANDROID_RELEASE.md` §6). |
| Has the app been independently security reviewed (MASA)? | No | Optional |

## Data types

"Collected" means it leaves the phone to Samarth's servers. "Shared" means it goes to a third party.
Processors acting for Samarth, such as Supabase, Expo, Google FCM, Sentry and MSG91 (sign-in codes), are not "sharing" in Google's
terms.

| Play data type | What exactly | Collected | Shared | Required or optional | Purposes |
|---|---|---|---|---|---|
| Personal info → Name | Full name | Yes | Yes: with employers the candidate applies to | Required | App functionality, Account management |
| Personal info → Phone number | Mobile number (sign-in) | Yes | Yes: with employers the candidate applies to | Required | App functionality, Account management |
| Personal info → Address | Locality and PIN code (typed, not GPS) | Yes | Yes: with employers the candidate applies to | Required | App functionality |
| Personal info → Other info | Education, experience, skills, expected salary, availability, shifts, preferred job categories, language, the 18+ confirmation | Yes | Yes (profile fields in the application) | Required (most); optional (salary, other skills) | App functionality, Personalisation (job matching and alerts) |
| Files and docs | CV (PDF, DOC, DOCX) | Yes | Yes: with employers the candidate applies to | Optional | App functionality |
| Financial info → User payment info | UPI ID, only when requesting a Rewards payout | Yes | No | Optional | App functionality (paying rewards) |
| App activity → App interactions | Events such as job viewed, job saved, search performed (whether there was a query and its length, **not** the words), filter used | Yes | No | Required (cannot be switched off in the MVP) | Analytics |
| App activity → Other user-generated content | Text of a report about a job (up to 1,000 characters) | Yes | No | Optional | App functionality (safety, moderation) |
| Device or other IDs | Expo push token (used to deliver notifications) | Yes | No | Optional (only if notifications are on) | App functionality |
| App info and performance → Crash logs | Crash and error reports: stack trace, app version, phone model and Android version. No user, name, number, IP address or screenshots; personal data is removed from messages (`lib/crash-reporting.ts`) | Yes, **once `EXPO_PUBLIC_SENTRY_DSN` is set** (H-39) | No (Sentry is a processor) | Required (cannot be switched off in the MVP) | App functionality (fixing faults) |
| App info and performance → Diagnostics | App start and session counts used for the crash-free rate | Yes, **once `EXPO_PUBLIC_SENTRY_DSN` is set** | No | Required | App functionality (fixing faults) |

**Not collected:**
- precise or approximate device location (no location permission);
- contacts;
- photos or videos;
- audio;
- calendar;
- SMS or call logs;
- health;
- web browsing;
- advertising ID (no ads or ad SDKs).

**Analytics note:** analytics events are stored by Samarth with a salted hash instead of the user id
(`analytics_events.user_ref`). They are still linked to the app install, so answer "collected".

## Questions for Legal

1. Is applying to a job a user-initiated transfer that Google exempts from "sharing"?
2. Are analytics events "processed ephemerally"? (No: they are stored.)
3. The retention periods to state in the privacy notice (`RETENTION_MATRIX.md`).
4. Does the in-app deletion request meet Google's requirement, together with the web page?
