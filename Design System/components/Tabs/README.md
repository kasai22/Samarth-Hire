Switches between peer views of the same content (applicant stages, Saved / Applied / Closed).

**Variants:** scrollable with counts (web) · fixed fill (`--fill`, Android, max 3–4 tabs).

**Figma:** Component `Tab` · `Selected`, `State`, Boolean `Count`; `Tabs` Auto Layout horizontal with bottom 1px `border`; indicator 3px `brand-green`.

**Rules:** `role="tablist"` / `tab` / `aria-selected`; arrow keys move between tabs. Counts update live when a status changes. Don’t use tabs for sequential steps (use Stepper).
