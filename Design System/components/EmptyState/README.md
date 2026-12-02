Explains why a view is empty and offers the next step.

**Consumer provides:** icon, title, one-line body, one action.

**Cases to design (from the PRD screen inventory):** No applications yet · No jobs nearby · Filters return zero · No applicants yet (employer) · No jobs posted (employer) · Report queue clear (admin) · Offline/failed to load (with Retry).

**Rules:** title states the situation, body says what happens next, the button does it. Filtered-zero names the filter to remove. No illustrations of people; icon tile in `green-100` / `brand-green`.

**Figma build:** Component `EmptyState` · Auto Layout vertical, centre, padding `space-10`/`space-6`, max width 360; Icon tile 72 (`radius-lg`) → Title (`h3`) → Body (`body-sm`, `ink-muted`) → Button (lg).

**v2 additions:** error/offline (`sm-empty__art--error`) with Try again; employer zero state (`--gold` art) with a share action.
