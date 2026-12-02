Icon-only action for app bars, toolbars, table rows and dismiss controls.

**Consumer provides:** icon, `aria-label` (required), optional notification dot, variant, size.

| Variant | Class | Use |
|---|---|---|
| Standard | `sm-iconbtn` | App bar actions, close, more |
| Tonal | `--tonal` | Toggle actions with state (Save job) |
| Filled | `--filled` | Single creation action (Add job) |
| Outline | `--outline` | Toolbar actions on web (Export, Share) |

**Sizes:** 48 (`touch-min`, default, Android) · 44 `--md` (web) · 32 `--sm` (dense admin tables; keep 44px hit area with padding).

**Figma:** Component Set `IconButton` · `Variant`, `Size=48|44|32`, `State=Default|Hover|Pressed|Focus|Disabled`, Boolean `Dot` · Frame fixed square, icon 24 (lg) / 20 centred, radius `radius-pill`.

**Rules:** always a tooltip on web; never put two filled icon buttons together; a toggled state (saved) changes the icon too, not just its colour.
