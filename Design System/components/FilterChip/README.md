Toggleable filter for job discovery (location, shift, category, experience).

**Consumer provides:** label, pressed state, optional count.

**Figma build:** Component Set `FilterChip` · Variants `Selected=Off|On`, `State=Default|Hover|Focus`, Boolean `Count` · Auto Layout horizontal, height 40 (hit area padded to `touch-min`), padding H `space-4`, radius `radius-pill`.

**Rules:** use `aria-pressed`; selected adds a check icon so the state isn’t colour-only. Horizontal scroll row on Android with the first chip flush to `space-4`. Include a “Clear all” ghost button once 2+ chips are on. Filter results that hit zero → EmptyState with the active filter named.

**v2 additions:** dropdown chip (`--dropdown`, opens a Menu/BottomSheet), disabled chip, Clear all ghost button, horizontal scroll row (`sm-chipscroll`).
