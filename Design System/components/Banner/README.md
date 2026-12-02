Inline, persistent message about system state; sits at the top of the content it refers to.

**Consumer provides:** tone, title, body, optional action.

| Tone | Class | Use |
|---|---|---|
| Info | `sm-banner--info` | Notification permission denied, tips |
| Success | `sm-banner--success` | Payment verified, job published |
| Warning | `sm-banner--warning` | Payment pending/confirming, job expiring in 3 days |
| Danger | `sm-banner--danger` | Payment failed, account suspended, listing hidden |

**Rules:** icon + title always; body text in `ink` for readability. Danger uses `role="alert"`, others `role="status"`. Payment copy must answer “was I charged?” and “is my draft safe?” in the first line (PRD: return URL ≠ proof of payment, so show “Confirming” rather than success until the webhook lands).

**Figma build:** Component Set `Banner` · Variant `Tone=…`, Boolean `Action` · Auto Layout horizontal, padding `space-3`/`space-4`, gap `space-3`, radius `radius-md`.

**v2 additions:** Neutral tone (`--neutral`) for offline/system notices, inline actions (`sm-banner__actions` with links), dismiss icon button (`sm-banner__close`). Don’t make danger banners dismissible until the issue is resolved.
