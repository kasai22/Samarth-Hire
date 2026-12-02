Triggers one action; Primary is the single most important action on a screen.

**Consumer provides:** label (verb-first), variant, size, optional leading icon, disabled/loading state.

| Variant | Class | Use |
|---|---|---|
| Primary | `sm-btn--primary` | One per screen/sheet: Apply now, Verify OTP, Pay, Publish job |
| Secondary | `sm-btn--secondary` | Paired alternative: Save job, Save draft |
| Accent | `sm-btn--accent` | Monetisation moments only (Choose package, Upgrade). `on-gold` text — never white |
| Ghost | `sm-btn--ghost` | Cancel, Resend OTP, tertiary links in toolbars |
| Danger | `sm-btn--danger` | Hide listing, Suspend account, Report job — always followed by a named confirmation |

**Sizes:** `sm-btn--lg` = `control-lg` (52px) for Android candidate flows; default = `control-md` (44px) for employer/admin web. Add `sm-btn--block` for full-width sticky CTAs.

**Figma build:** Component Set `Button` · Variants `Variant=Primary|Secondary|Accent|Ghost|Danger`, `Size=lg|md`, `State=Default|Hover|Pressed|Focus|Disabled|Loading` · Auto Layout horizontal, hug × fixed height, padding H `space-5` (lg: `space-6`), gap `space-2`, radius `radius-md` · Boolean prop `Leading icon` + instance swap.

**States:** Loading keeps the label (“Verifying…”) with a spinner and `aria-busy="true"`, blocks double-submits — mandatory on Pay and Apply. Disabled uses `surface-sunken` / `ink-subtle`; prefer an enabled button + inline validation over disabled where the user can’t tell why.

**Don’t:** stack two Primary buttons; use OK/Submit/Proceed; put white text on gold.

**v2 additions:** `sm-btn--sm` (32px, admin tables) · icon-only square inside sticky Apply bar · `sm-btn--destructive` (solid danger, only inside a confirmation Dialog) · `sm-btn--success` (rare, e.g. Approve in moderation).
