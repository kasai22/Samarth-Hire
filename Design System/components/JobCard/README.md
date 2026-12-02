Summary of one job in a list; the whole card is one link to Job Details.

**Consumer provides:** job title, company name, verified flag, salary range + period, locality + distance, shift, experience, posted/expiry dates, optional application status (My Applications).

**Anatomy (vertical Auto Layout, padding `space-4`, radius `radius-lg`, 1px `border`, `shadow-sm`):** Title (`h3`) + Company (`body-sm`, verified shield) · optional StatusBadge top-right · Pay (`brand-green`, bold — salary is the #1 decision factor) · Meta row (wrap, gap `space-2`/`space-4`, 16px icons) · Footer divider + dates (`caption`).

**Rules:**
- Always show pay. If the employer gives none, show “Salary not disclosed” in `ink-muted` — no blank.
- One tap target (the card); no nested buttons. Put Save/Share on Job Details.
- Give the link an `aria-label` that reads title, company, pay, locality in one sentence.
- Skeleton: same frame with `surface-sunken` bars (title 60%, pay 40%, meta 80%).
- Expired job in My Applications: keep the card, swap the badge to Expired, drop the shadow.

**v2 additions:** Featured (`--featured`, `gold-050` ground, gold border, Featured badge — only for paid Featured add-on), Expired (`--expired`, no shadow, muted title), Skeleton.
