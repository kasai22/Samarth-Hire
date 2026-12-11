Samarth Hire is a local hiring marketplace for frontline work in Visakhapatnam: an Android app for job seekers, a web app for employers and a web console for admins. The tagline is **Frontline and Bulk Hiring** Design for a first-time smartphone user on a low-cost Android phone, reading in Telugu, on patchy mobile data.

## Principles

- **Pay, place, shift first.** Every job surface leads with salary, locality and timing — the three things a candidate decides on.
- **No CV required.** Short forms, numeric keyboards, smart defaults. Ask only what the employer will see.
- **Status is a promise.** Every application shows where it stands, in words and an icon, even when notifications are off.
- **Two languages, one layout.** Every screen is designed in English and Telugu; Telugu runs ~30% longer and needs taller leading.
- **Calm money.** Payment screens say what happened, whether money moved, and what to do next.

## Colour

The palette comes from the logo: forest green, marigold gold and a warm cream ground.

- **`brand-green`** = growth, livelihood, progress — the “go” colour. Use it for primary actions, active navigation, selected filters and salary figures. White (`on-brand`) on it reads 10.8:1.
- **`brand-gold`** = opportunity and prosperity (the marigold of Telugu celebrations). It is a **fill only**: Coming Soon, Featured, package selection, accents on green. Never set text or icons in gold on light grounds (1.8:1); use `gold-text` instead, and `on-gold` (ink) on gold fills.
- **`surface-canvas`** (cream) is the page/app background; cards and inputs sit on `surface` (white). This keeps the brand warm without tinting content.
- Text: `ink` for primary, `ink-muted` for metadata, `ink-subtle` for helpers and placeholders (lowest allowed, 5.0:1 on cream).
- Control outlines use `border-strong` (3.6:1+); decorative dividers use `border`.
- Feedback: `success`, `danger`, `info` with their `-bg` tints, and `gold-100`/`gold-text` for warnings. Always add an icon and a message.
- Application statuses each have a fixed pair — see the StatusBadge component. Only **Selected** is a solid fill; **Rejected** is neutral grey (shown to candidates as “Not selected”).
- Ratio: ~70% cream/white, ~20% green, ≤10% gold per screen.
- State layers: `hover-overlay` and `pressed-overlay` on neutral surfaces; `selected-bg` for selected rows, nav items and options; `disabled-bg` / `disabled-fg` for disabled controls (never the only cue).
- Inverse: `inverse-surface` + `inverse-ink` for Toasts and Tooltips, with `inverse-link` for their action labels.
- Navigation chrome: `nav-surface` + `on-nav` / `on-nav-muted` for the Android brand app bar and the web SideNav; gold marks the active item there.
- `skeleton` for loading placeholders; `gold-050` for Featured job grounds.

### Themes

- **Light** is the default and the brand's primary theme. **Dark** ships for Android system dark mode and admin late shifts: same token names, `surface-canvas` #0f1914, and `brand-green` lightened to #4cb880 with dark `on-brand` text. `brand-gold` and `on-gold` stay the same in both.
- Every text/ground pair named in a token's usage passes WCAG AA in both themes; most reach AAA. Never hard-code white on green: always use `on-brand`.

## Typography

- **Noto Sans** for Latin, **Noto Sans Telugu** for Telugu — metric-matched, free, and rendered well on low-end Android. Load both (`--font-sans` falls back to Telugu, `--font-telugu` leads with it).
- Mobile-first scale: `display` 32, `h1` 24, `h2` 20, `h3` 17, `body-lg` 18, `body` 16, `body-sm` 14, `label` 14/600, `button` 16/600, `caption` 12.
- Candidate-facing body copy is never below 16px. `caption` is for timestamps, never critical information.
- Telugu uses the `te-` styles: same sizes, leading 1.6–1.75 for vowel signs; `te-caption` floors at 13px.
- Use the ₹ symbol and Indian digit grouping (₹14,000; ₹1,20,000). Dates: “18 Dec”, “2 days ago”.
- The logo wordmark is lettering, not a UI font — don’t try to match it in headings.

## Spacing, radius, elevation

- 4px base: `space-1` … `space-16`. Screen margins on Android `space-4`; card padding `space-4` mobile, `space-6` web; form field gap `space-6`.
- Radii: `radius-sm` badges/OTP cells, `radius-md` buttons/inputs, `radius-lg` cards/sheets, `radius-pill` chips and status pills.
- Elevation is border-first: cards = 1px `border` + `shadow-sm`. `shadow-md` only for sticky Apply bars and menus; `shadow-sheet` for bottom sheets and modals over `scrim`.

## Touch and accessibility

- Every candidate control is at least `touch-min` (48px). Primary Android CTAs use `control-lg` (52px); web controls `control-md` (44px).
- Focus: 2px `focus-ring` (blue) with a 2px offset on every interactive element, so it lands on the surface around a green control (5.7:1 on cream).
- Text meets WCAG AA (4.5:1) everywhere; most pairs reach AAA. Status and errors never rely on colour alone.
- Respect `prefers-reduced-motion`: colour changes stay, movement becomes instant or a fade, loaders slow down.

## Motion

- Durations: `duration-instant` 80 (press, tick) · `duration-fast` 120 (hover, colour) · `duration-base` 200 (menus, tooltips, toast) · `duration-slow` 300 (sheets, dialogs in; out uses base).
- Easing: `ease-standard` for on-screen change, `ease-enter` for arrivals, `ease-exit` for departures. Animate opacity and transform only, never layout.

## Layout

- Breakpoints: `bp-compact` (phones, 4-col), `bp-medium` 600 (8-col), `bp-expanded` 1024 (12-col, SideNav), `bp-wide` 1440 (content centred at `container-max`).
- Chrome sizes: `appbar-h` 56, `bottomnav-h` 64, `sidenav-w` 256 / `sidenav-w-collapsed` 72, `form-max` 640, `dialog-w` 480.
- Layering: `z-sticky` < `z-nav` < `z-dropdown` < `z-overlay` < `z-toast` < `z-tooltip`.
- Borders: `border-1` default; `border-2` for error inputs and selected cards.
- Screen-reader labels on all icon-only controls; job cards expose one sentence (title, company, pay, locality).

## Voice and copy

- Plain, warm, direct; second person (“you”). Sentence case everywhere. No emoji.
- Verb-first buttons: “Apply now”, “Verify OTP”, “Post a job”, “Choose package”. Never OK, Submit or Proceed.
- Errors say what to do: “Enter a 10-digit mobile number.” Payment errors say whether money moved: “No money was taken. Your draft is saved.”
- Candidate-facing outcome copy is kind: “Not selected” rather than “Rejected”.
- Telugu strings are written by a native reviewer, not machine-translated; keep one glossary for status names.

## Iconography

- Outline icons, 2px stroke, round caps and joins, on a 24px grid; sizes `icon-sm` 16, `icon-md` 20, `icon-lg` 24. Icons inherit text colour.
- Use the `assets/Icons/` set (49 glyphs, Lucide-compatible names) for every UI icon; fill gaps from **Lucide** at the same stroke. Inline SVGs so icons inherit `currentColor`.
- Icons never carry meaning alone: pair with a label, or an `aria-label` + tooltip for icon-only buttons.
- Core glyphs: send (Applied), star (Shortlisted), phone (Contacted), calendar (Interview), check (Selected), minus-circle (Not selected), map pin, clock, briefcase, shield-check (Verified employer), rupee.

## Logo

- Use `assets/Logos/samarth-logo-lockup.png` (horizontal lockup with tagline) on `surface-canvas` or `surface`.
- Clear space: the height of the “S” mark’s gold stroke on every side. Minimum width 120px for the lockup on screens.
- Use `samarth-logo-horizontal.png` (mark + “Samarth Hire”, no tagline) in app bars and the side nav, and `samarth-mark.png` where space is tight.
- Don’t recolour, outline, stretch or place it on photos or on `brand-gold`. On `brand-green`, nav surfaces or dark themes, use the `-reversed` files (cream + gold).
- The files are transparent PNGs; production still needs SVG masters (full lockup, lockup without tagline, mark only, reversed).

## Platforms

- **Android (candidates):** bottom navigation (Jobs, My Applications, Profile), sticky full-width Apply bar, OTP sign-in only at the moment of applying.
- **Employer web:** left nav, tables with StatusBadges, package selection as cards with an Accent button, Candidate Database as a ComingSoonCard.
- **Admin web:** dense tables (`body-sm`, `control-sm` actions with 44px hit areas), Danger actions always followed by a named confirmation and audit note.

## Further reading

- **Patterns:** how components combine into the candidate, employer and admin flows, the feedback ladder and bilingual layout rules.
- **Component inventory:** every component, its class and its Figma property set.
- **Exports:** `assets/Exports/samarth-figma-tokens.json` holds all tokens for Figma Variables (Light/Dark modes).
