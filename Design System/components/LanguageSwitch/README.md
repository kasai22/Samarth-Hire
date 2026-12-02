Segmented control to switch the app between English and Telugu.

**Consumer provides:** current language; persists per user (PRD).

**Rules:** each option is labelled in its own language (“తెలుగు”, never “Telugu”) with `lang` set. `role="radiogroup"` + `aria-checked`. Shown on the first launch screen and in Settings. Switching re-renders UI strings only — never translates employer-written job content or transactional records (order IDs, statuses stored in English).

**Figma build:** Component `LanguageSwitch` · Variant `Selected=EN|TE` · Auto Layout, padding 4, gap 4, `surface-sunken` track, `radius-pill`; options min 72×40.
