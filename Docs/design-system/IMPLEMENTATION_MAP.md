# Samarth Design System — Implementation Map

Source of truth: `Design System/` (unchanged by app work). This file maps every token and component to where it will live in code, and records gaps and fallbacks. Phase 0 plan; paths are targets for Phase 1+.

## 1. Audit summary
| Asset | Content | Notes |
|---|---|---|
| `tokens.json` | Canonical tokens: colour (light + dark), type styles (incl. `te-*`), spacing, radius, shadow, size, breakpoint, z-index, opacity, border width, duration, easing | Generator input for both platforms. |
| `tokens.css` | CSS custom properties, `:root`/`[data-theme=light]` + `[data-theme=dark]` | Used verbatim on web. |
| `components/bundle.css` | 43 components as `sm-*` classes, states, reduced-motion rules; `@import` of Google Fonts | Used verbatim on web, **except** the font `@import` line is dropped by the sync script in favour of `next/font` (same families, self-hosted). |
| `components/*/README.md`, `preview.html` | Anatomy, rules, states; HTML references | Rules → component props/tests. |
| `patterns.md` | Flow compositions, feedback ladder, bilingual rules | Drives screen composition (TRACEABILITY §1). |
| `assets/Icons` | 49 outline SVGs, Lucide-compatible names | Generated into React (web) and react-native-svg (mobile) components. Gaps filled from Lucide at the same stroke. |
| `assets/Logos` | One raster lockup (1774×887, cream ground) | SVG master, mark-only and reversed versions are missing (D-48). |
| `assets/Exports` | DTCG Figma tokens | Not used by code; kept for design. |
| JS behaviour | **None shipped** (`api/*` says "documentation only") | Behaviour (focus traps, menus, toasts, sheets) is implemented by us; see §4. |

## 2. Token pipeline
```
Design System/tokens.json ──scripts/sync-design-system.ts──▶ packages/design-tokens/
                                                             ├─ src/tokens.light.ts / tokens.dark.ts  (RN: colours, spacing, radii, sizes, type styles as RN TextStyle)
                                                             ├─ src/index.ts                           (typed `tokens`, `useTokens()` theme hook)
                                                             ├─ css/tokens.css                         (byte copy of Design System/tokens.css)
                                                             └─ css/bundle.css                         (copy minus font @import)
Checksum test: fails CI if the copies differ from the source (excluding the documented @import removal).
```
| Token group | Web | Android (React Native) |
|---|---|---|
| Colour (all semantic + ramps, light/dark) | `var(--token)` via tokens.css; `data-theme` on `<html>` | `tokens.color.*` via ThemeProvider (`useColorScheme`; light only at launch, D-47) |
| Type styles `display…caption`, `te-*` | DS classes `.h1`, `.body`… or `font: var(--text-*)`; `lang="te"` → `sm-te` | `Text` variants `<T variant="h2">` mapping size/line-height/weight; when locale = te, the variant resolves to the `te-*` style and the Noto Sans Telugu family. Weights map to font files (400/500/600/700). |
| Font families | `next/font/google`: Noto Sans + Noto Sans Telugu → `--font-sans`, `--font-telugu` | `expo-font` with `@expo-google-fonts/noto-sans`, `noto-sans-telugu` |
| Spacing `space-1…16` | `var(--space-*)` | `tokens.space[1…16]` (numbers in dp) |
| Radius | `var(--radius-*)` | `tokens.radius.*` |
| Shadow `sm/md/sheet` | `var(--shadow-*)` | Android `elevation` 1 / 4 / 8 + `shadowColor` from ink. Border-first rule kept (1 px `border`). |
| Size (`touch-min`, `control-*`, `icon-*`, chrome) | CSS vars | `tokens.size.*`; every pressable gets `minHeight: touch-min` + `hitSlop` |
| Breakpoints | CSS media queries at 600/1024/1440 | `useWindowDimensions` → `compact`/`medium` (2-column JobCard grid ≥ 600) |
| Z-index | CSS vars | Portal/Modal layering order in RN |
| Duration / easing | CSS vars; `prefers-reduced-motion` already in bundle.css | `react-native-reanimated` with `Easing.bezier` values; `AccessibilityInfo.isReduceMotionEnabled` → instant/fade |
| Opacity, border width | CSS vars | constants |

## 3. Component map
Web path: `apps/portal/src/ui/<Name>.tsx` (renders DS classes). Android path: `apps/employee/src/ui/<Name>.tsx` (RN re-implementation). "—" = not used on that platform per DS/PRD.

| DS component | DS class | Web component | Android component | Platform notes |
|---|---|---|---|---|
| AppBar | `sm-appbar` | — | `AppBar` (brand/standard/contextual) | Brand variant uses the raster lockup until the reversed SVG arrives (D-48). |
| ApplicationTimeline | `sm-timeline` | `ApplicationTimeline` (applicant detail) | `ApplicationTimeline` | Steps from `packages/shared` status order; skipped steps hidden. |
| Avatar | `sm-avatar` | `Avatar` | `Avatar` | Candidates: initials only (D-10). |
| Banner | `sm-banner` | `Banner` | `Banner` | role status/alert; payment copy per DS. |
| BottomNav | `sm-bnav` | — | Expo Router `Tabs` with custom `tabBar` = `BottomNav` | 4 tabs (D-13); counter badge. |
| BottomSheet | `sm-sheet` | — | `BottomSheet` (`@gorhom/bottom-sheet`, styled with tokens) | Filters, report, OTP, pickers. |
| Breadcrumb | `sm-crumbs` | `Breadcrumb` | — | |
| Button | `sm-btn` (+ variants/sizes) | `Button` | `Button` | Loading state mandatory on Pay/Apply/Verify; blocks double submit. |
| Checkbox | `sm-check` | `Checkbox` | `Checkbox` | |
| ComingSoonCard | `sm-soon` | `ComingSoonCard` | — | Non-focusable, no links (EMPLOYER-017). |
| DataTable | `sm-table`, `sm-tablebar`, `sm-tablewrap` | `DataTable` (server-paginated, sortable, `aria-sort`, card list < 1024 px) | — | |
| Dialog | `sm-dialog` | `Dialog` (Radix Dialog / AlertDialog behaviour) | `ConfirmSheet` (DS: prefer BottomSheet on Android for > 2 lines) + RN `Modal` for short confirms | |
| EmptyState | `sm-empty` | `EmptyState` | `EmptyState` | All PRD empty cases enumerated in the README. |
| FileUpload | `sm-upload`, `sm-file` | `FileUpload` (company logo) | `FileUpload` (CV via document picker) | Never shows storage URLs. |
| FilterChip | `sm-chip`, `sm-chipscroll` | `FilterChip` (admin/employer filters) | `FilterChip` + horizontal `ScrollView` | `accessibilityState.selected` + check icon. |
| IconButton | `sm-iconbtn` | `IconButton` + Tooltip | `IconButton` | `aria-label` / `accessibilityLabel` required (type-enforced). |
| JobCard | `sm-jobcard` (+ featured/expired) | `JobCard` (employer preview) | `JobCard` | One pressable; spoken label = title, company, pay, locality. |
| LanguageSwitch | `sm-lang` | `LanguageSwitch` | `LanguageSwitch` | Options labelled in their own language. |
| Link | `sm-link` | `Link` (Next `Link`) | `TextLink` | |
| ListItem | `sm-list__item` | — | `ListItem` | |
| Menu | `sm-menu` | `Menu` (Radix DropdownMenu; `menuitemradio` for status) | `ActionSheet` (BottomSheet list) | Only allowed transitions offered. |
| NotificationItem | `sm-notif` | — | `NotificationItem` | |
| OtpInput | `sm-otp` | `OtpInput` (admin TOTP) | `OtpInput` (SMS auto-fill via `textContentType`/`autoComplete="sms-otp"`) | |
| PackageCard | `sm-pkg`, `sm-pkgs` | `PackageCard` radiogroup | — | Data from `packages`, never hard-coded. |
| Pagination | `sm-page` | `Pagination` | — (infinite scroll + "Load more") | |
| ProgressBar | `sm-progress` | `ProgressBar` | `ProgressBar` | Profile strength, upload, confirming payment. |
| Radio / ChoiceCard | `sm-radio`, `sm-choicecard` | `RadioGroup`, `ChoiceCard` | `RadioGroup`, `ChoiceCard` | |
| SearchField | `sm-search` | `SearchField` (outline) | `SearchField` (filled) | 300 ms debounce. |
| Select | `sm-select`, `sm-listbox` | `Select` (native select ≤ 15 options; searchable Popover for localities) | `SelectSheet` (searchable BottomSheet) | |
| SideNav | `sm-snav` | `SideNav` (employer + admin configs; drawer < 1024) | — | Candidate Database item with lock + SOON. |
| Skeleton | `sm-skel` | `Skeleton` | `Skeleton` | 10 s cap → error state. |
| Spinner | `sm-spinner` | `Spinner` | `Spinner` (`ActivityIndicator` tinted, labelled) | |
| StatCard | `sm-stat` | `StatCard` | — | Delta colour by meaning. |
| StatusBadge | `sm-badge` | `StatusBadge` | `StatusBadge` | Keyed by enum; candidate label "Not selected". |
| Stepper | `sm-stepper` | `Stepper` (5 steps, post a job) | `Stepper` compact (3 steps, profile) | |
| Switch | `sm-switch` | `Switch` | `Switch` | Push toggle requests OS permission, reverts if denied. |
| Tabs | `sm-tabs` | `Tabs` (Radix Tabs; counts) | `Tabs` fill | |
| Tag | `sm-tag` | `Tag` | `Tag` | |
| TextField / Textarea | `sm-field`, `sm-input`, `sm-textarea` | `TextField`, `Textarea` | `TextField`, `Textarea` | Validate on blur; error = 2 px danger + icon + text. |
| Toast | `sm-toast` | `Toaster` (queue, 4 s / 6 s, pause on hover) | `Toast` (above BottomNav) | |
| Tooltip | `sm-tip` | `Tooltip` (Radix) | — (DS: web only) | |
| Cover | `components/Cover/preview.html` | — | — | Presentation cover only; not a product component. |
| Icons | inline SVG `sm-icon` | `scripts/gen-icons` → `src/ui/icons/*.tsx` (currentColor) | `react-native-svg` components (colour prop) | |

## 4. Behaviour not supplied by the DS (implemented by us, styled by DS)
Focus trap and return (Dialog), roving focus and Esc (Menu, Tabs), toast queue, bottom-sheet gestures, OTP auto-advance/paste/SMS autofill, debounce, table sort/selection state, Android back handling, keyboard avoidance. On web, **Radix primitives are used unstyled**: they render our `sm-*` markup through `asChild` and add no CSS of their own.

## 5. Gaps and fallbacks (no new brand direction)
| Gap | Fallback | Status |
|---|---|---|
| Job badges for **paused, closed, removed** (DS ships draft/pending/active/expired/hidden) | Compose existing classes and icons only: paused = `sm-badge--draft` style + `pause` icon; closed = `sm-badge--expired` + `x-circle`; removed = `sm-badge--hidden` + `trash`; suspended (admin) = existing `sm-badge--hidden`. "Payment failed" is shown by Banner, not a badge. | Documented; design review requested |
| Date / time input (deadline, interview) | Native `<input type="date|time">` inside `sm-field`/`sm-input`; Android `@react-native-community/datetimepicker` (not needed in MVP: candidates don't pick dates except "other date" availability) | Documented (DS lists date picker as not in MVP) |
| Charts (admin analytics) | SVG charts using `brand-green`, `brand-gold` fills, `info`, `contact`, `ink-muted`; text in `ink`; no new hues | Documented (DS: "use the dataviz palette from brand colours") |
| Reversed logo, mark-only, SVG masters, Android adaptive icon, splash | Raster lockup on cream for splash/web; interim app icon cropped from raster, **release-blocking** until supplied | D-48 |
| Receipt print layout | `sm-root` page using existing type/spacing tokens; `@media print` hides nav | Documented |
| Admin filter bar | Composition of Select + FilterChip + SearchField in `sm-tablebar` | Composition only |
| Focus ring on Android | Android has no visible focus ring for touch; for keyboard/D-pad, a `focus-ring`-coloured 2 px border is applied on focus | Documented |
| Dark theme on web | Tokens support it; not enabled at launch (D-47) | Deferred |
