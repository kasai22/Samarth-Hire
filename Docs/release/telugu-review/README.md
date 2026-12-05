# Telugu review package

**Status: NOT REVIEWED.** Every Telugu string in the product is a machine draft (D-70). Nothing
here has been checked by a native Telugu speaker. Release is blocked until it has been
(`HUMAN_ACTIONS_REQUIRED.md`, Telugu sign-off).

Written for: the native Telugu reviewer(s) and the product owner who arranges the review.

## What to review

| File | Who sees it | Priority | Strings |
|---|---|---|---|
| `candidate-app.csv` | Job seekers in the Android app (sign-in, onboarding, jobs, applications, rewards, help, notifications) | **P1: must be done before launch** | 490 |
| `shared.csv` | Both apps: buttons, form errors, statuses, common errors | **P1** | 96 |
| `employer-portal.csv` | Employers on the website when they choose Telugu | P2: before launch if employers will use Telugu | 933 |

The admin console is English-only (D-111) and is not part of the review.

Counts are as of the export date. Regenerate after any text change with
`pnpm i18n:review export` (rows already reviewed and unchanged are left out; `--all` includes them).

## How to fill in each row

Open the CSV in Google Sheets or Excel. Keep the file as CSV (UTF-8) when saving.

| Column | What to do |
|---|---|
| `key` | Do not edit. It identifies the string. |
| `english` | The source text. |
| `telugu_draft` | The machine draft. |
| `placeholders` | Words in `{curly braces}` that the app fills in (a job title, an amount, a count). Keep every one exactly as written, in English, inside the braces. You may move them within the sentence. |
| `verdict` | `ok` if the draft is correct and natural, `fix` if you give a corrected text, `unclear` if you need context (explain in `notes`). |
| `corrected_telugu` | Only for `fix`: the full corrected text. |
| `notes` | Anything the team should know. |

Plural texts look like `{count, plural, one {# job} other {# jobs}}`. Translate only the words
inside the inner braces; keep `count`, `plural`, `one`, `other` and `#` as they are. `#` is
replaced by the number.

## Voice and glossary (decide once, then apply everywhere)

- Simple, everyday Telugu, not formal or Sanskritised. Keep English words people actually use:
  OTP, CV, PIN, UPI, GST, Wi-Fi, SMS.
- Numbers and money use Western digits (₹399, 5 jobs).
- **Brand name:** the drafts now write the brand as **సమర్థ్** everywhere, with a zero-width
  non-joiner before case endings such as **సమర్థ్‌లో** and **సమర్థ్‌ను**. Confirm this spelling or
  give the preferred form; it appears about 70 times.
- Glossary terms (check these first, then keep them consistent):

| English | Current draft |
|---|---|
| Applied | దరఖాస్తు చేశారు |
| Shortlisted | షార్ట్‌లిస్ట్ అయ్యారు |
| Contacted | సంప్రదించారు |
| Interview scheduled | ఇంటర్వ్యూ ఖరారైంది |
| Selected | ఎంపికయ్యారు |
| Rejected | తిరస్కరించారు |
| Find Jobs / My Applications / My Profile | ఉద్యోగాలు వెతకండి / నా దరఖాస్తులు / నా ప్రొఫైల్ |
| Enter the code (OTP screen) | కోడ్ నమోదు చేయండి |
| Samarth Rewards | సమర్థ్ రివార్డ్స్ |
| Applicants / Post a job / Plans & billing | దరఖాస్తుదారులు / ఉద్యోగం పోస్ట్ చేయండి / ప్లాన్‌లు & బిల్లింగ్ |

Text about privacy, payments, refunds and rewards also needs legal or business review. The
Telugu review covers language only, not whether the policy is right.

## Returning the review (engineering)

```bash
pnpm i18n:review import Docs/release/telugu-review/candidate-app.csv --reviewer "Full name" --dry-run
pnpm i18n:review import Docs/release/telugu-review/candidate-app.csv --reviewer "Full name"
pnpm i18n:review status            # reviewed / pending / stale per surface
pnpm i18n:review status --strict   # exits 1 until every user-facing string is reviewed
```

The import refuses a correction whose placeholders differ from the English. It records each `ok`
or `fix` with the reviewer's name and date in `packages/i18n/te-review-status.json`. A string
counts as reviewed only through such an import. If the English or Telugu text changes later, the
string becomes **stale** and returns to the next export. Fill in the sign-off table in
`packages/i18n/TELUGU_REVIEW.md` once each area is complete.
