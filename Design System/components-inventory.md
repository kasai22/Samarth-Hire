# Component inventory

Every component, the CSS class it ships as, and its Figma property set. In Figma, build each as a Component Set with these properties, bind fills, strokes, radii and spacing to Variables from `assets/Exports/samarth-figma-tokens.json`, and use Auto Layout everywhere. Interaction states on every interactive component: Default · Hover (web) · Pressed · Focus (2px `focus-ring`, 2px offset) · Disabled.

## Actions

| Component | Class | Figma properties |
|---|---|---|
| Button | `sm-btn` | Variant = Primary, Secondary, Accent, Ghost, Danger, Destructive · Size = lg 52, md 44, sm 32 · State (+ Loading) · Leading icon (bool + swap) · Full width (bool) |
| IconButton | `sm-iconbtn` | Variant = Standard, Tonal, Filled, Outline · Size = 48, 44, 32 · State · Dot (bool) |
| Link | `sm-link` | Type = Inline, Standalone, Muted · Leading/Trailing icon (bool) |

## Inputs

| Component | Class | Figma properties |
|---|---|---|
| TextField | `sm-field` + `sm-input` | State = Default, Hover, Focus, Filled, Error, Success, Disabled · Prefix / Suffix (text) · Trailing icon (bool) · Helper (bool) · Required (bool) |
| Textarea | `sm-textarea` | State · Counter (bool) |
| OtpInput | `sm-otp` | Cell State = Empty, Focus, Filled, Error · Length = 6 |
| Select | `sm-select` | State = Default, Open, Error, Disabled |
| SearchField | `sm-search` | Style = Outline, Filled · Has value (bool) |
| Checkbox | `sm-check` | Checked = False, True, Mixed · State · Hint (bool) |
| Radio | `sm-radio` / `sm-choicecard` | Selected · State · Style = Plain, Card |
| Switch | `sm-switch` | On · State |
| FilterChip | `sm-chip` | Selected · Count (bool) · Dropdown (bool) · State |
| LanguageSwitch | `sm-lang` | Selected = EN, TE |
| FileUpload | `sm-upload` / `sm-file` | State = Idle, Drag, Uploading, Uploaded, Error |

## Navigation

| Component | Class | Figma properties |
|---|---|---|
| AppBar | `sm-appbar` | Type = Brand, Standard, Contextual · Actions (0–2) |
| BottomNav | `sm-bnav` | Active = Jobs, Applications, Saved, Profile · Item Badge (bool) |
| SideNav | `sm-snav` | Collapsed (bool) · Item Active · Item Trail = None, Counter, Soon |
| Tabs | `sm-tabs` / `sm-tab` | Style = Scroll, Fill · Tab Selected · Count (bool) |
| Breadcrumb | `sm-crumbs` | Levels = 2–4 |
| Pagination | `sm-page` | Current page · Ellipsis (bool) |
| Stepper | `sm-stepper` | Steps = 3, 5 · Step State = Done, Current, Upcoming |

## Overlays

| Component | Class | Figma properties |
|---|---|---|
| Dialog | `sm-dialog` | Type = Destructive, Confirm · Icon (bool) |
| BottomSheet | `sm-sheet` | Footer (bool) · Height = Hug, 90% |
| Toast | `sm-toast` | Action = None, Text, Dismiss · Leading icon (bool) |
| Tooltip | `sm-tip` | Placement = Bottom, Top · Shortcut (bool) |
| Menu | `sm-menu` | Item Type = Default, Selected, Danger, Disabled · Label / Separator |

## Content and data

| Component | Class | Figma properties |
|---|---|---|
| JobCard | `sm-jobcard` | Type = Default, Applied, Featured, Expired, Skeleton · Verified (bool) |
| StatusBadge | `sm-badge` | Status = Applied, Shortlisted, Contacted, Interview, Selected, Rejected, Draft, Pending, Active, Expired, Hidden, Soon · Size = md, sm |
| ApplicationTimeline | `sm-timeline` | Step State = Done, Current, Upcoming, Ended |
| PackageCard | `sm-pkg` | Selected · Featured (bool) · Disabled |
| DataTable | `sm-table` | Row State = Default, Hover, Selected · Density = Default, Dense · Header Sort = None, Asc, Desc |
| StatCard | `sm-stat` | Delta = Up good, Up bad, Down, Neutral |
| ListItem | `sm-list__item` | Lead = Icon, Avatar, None · Trail = Chevron, Value, Switch · Danger (bool) |
| NotificationItem | `sm-notif` | Read (bool) · Tone = Status colours |
| Avatar | `sm-avatar` | Type = Person, Company, Placeholder · Size = 32, 40, 64 · Verified (bool) |
| Tag | `sm-tag` | Style = Neutral, Brand, Outline · Removable (bool) |
| ComingSoonCard | `sm-soon` | — |

## Feedback

| Component | Class | Figma properties |
|---|---|---|
| Banner | `sm-banner` | Tone = Info, Success, Warning, Danger, Neutral · Actions (bool) · Dismissible (bool) |
| EmptyState | `sm-empty` | Art = Brand, Gold, Error · Action = Primary, Secondary |
| ProgressBar | `sm-progress` | Type = Determinate, Indeterminate · Colour = Green, Gold |
| Skeleton | `sm-skel` | Shape = Text, Title, Circle, Block |
| Spinner | `sm-spinner` | Size = 16, 24, 40 |

## Not in MVP (add when scoped)

Date/time picker (interview scheduling is status-only in MVP), charts for admin analytics (use the dataviz palette from brand colours), map view of jobs, chat/messaging, rating and reviews, WhatsApp share sheet.
