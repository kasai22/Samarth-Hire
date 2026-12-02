Shows the current state of an application or job listing — always icon + label.

**Consumer provides:** status key, localised label.

| Application status | Class | Icon |
|---|---|---|
| Applied | `sm-badge--applied` (`info` on `info-bg`) | send |
| Shortlisted | `sm-badge--shortlisted` (`brand-green` on `green-100`) | star |
| Contacted | `sm-badge--contacted` (`contact` on `contact-bg`) | phone |
| Interview Scheduled | `sm-badge--interview` (`gold-text` on `gold-100`) | calendar |
| Selected | `sm-badge--selected` (`on-brand` on `brand-green`, the only solid fill) | check |
| Rejected | `sm-badge--rejected` (`ink-muted` on `surface-muted`) | minus |

Job states: `draft`, `pending` (payment pending), `active`, `expired`, `hidden` (admin), and `soon` (Coming Soon).

**Copy:** the data value stays `Rejected`; the candidate-facing label is “Not selected” and uses neutral, not red — it’s an outcome, not an error. Employer web may show “Rejected”.

**Figma build:** Component Set `StatusBadge` · Variant `Status=…` (12) · Auto Layout horizontal, height 28, padding L 10 / R `space-3`, gap `space-1`, radius `radius-pill`, 16px icon.

**Don’t:** convey status with colour alone; truncate Telugu labels — let the badge grow or move it below the title.

**v2 additions:** Small size (`sm-badge--sm`, 22px) for tables; Counter (`sm-counter`, `--brand`) for unread counts; Dot (`sm-dot`) + label for presence.
