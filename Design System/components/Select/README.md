Choose one option from a long list (category, locality, shift).

**Consumer provides:** label, options, value, placeholder (“Choose a locality”), error, disabled.

**Anatomy:** field (same box as TextField) + trailing chevron; open state shows a listbox (`sm-listbox` with `sm-menu__item` options, selected = `selected-bg` + check).

**Rules:** use native `<select>` on Android web views for reliability. Over ~15 options (localities) switch to a searchable list in a BottomSheet. Never use Select for 2–3 options — use Radio or chips.
