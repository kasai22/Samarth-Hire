# Telugu review tracker (D-70)

**Status: every Telugu string in `messages/te.json` is machine-drafted and NOT yet reviewed.**

The product owner approved machine translation for development (2026-12-03, D-70, amending D-43).
A native Telugu reviewer must sign off before release. This is a go-live gate.

## What to review
- `messages/te.json`: all keys. Keep `{placeholders}` exactly as they are.
- Taxonomy labels in the database (`label_te` / `name_te`: sectors, categories, localities,
  education, skills and other options). These are still empty, so the app shows English.
- Glossary first: application statuses, navigation labels, buttons, OTP and CV terms.

## Voice rules (Design System)
Simple everyday Telugu over formal or Sanskritised words. Keep common English loan words that
candidates actually use (OTP, CV, PIN, Wi-Fi, SMS). Use Western digits for numbers and amounts.

## Sign-off
| Area | Reviewer | Date | Notes |
|---|---|---|---|
| Common, validation, statuses | | | |
| Sign-in and onboarding | | | |
| My Profile, privacy, help, delete account (S2) | | | Privacy copy also needs legal review |
| Find Jobs, filters, job detail, report (S4/S5) | | | Check plural forms (`{count, plural, …}`) |
| Home dashboard, match reasons, rewards banner (S3) | | | `employee.home.*`; greeting uses `{part, select, …}`; rewards copy also needs Business/Legal review |
| Apply sheet, job card actions, My Applications, statuses (S6) | | | `employee.apply.*`, `employee.applications.*`, `employee.jobs.card.apply*`; status names are glossary terms |
| Errors | | | |
| Employer / admin | | | |
