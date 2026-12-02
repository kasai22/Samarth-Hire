Multiple independent choices, or a single consent confirmation.

**Consumer provides:** label, checked / indeterminate state, hint or error text, disabled.

**States:** unchecked · checked (`brand-green` fill, `on-brand` tick) · indeterminate (select-all in tables) · error (`danger` border + message) · disabled.

**Figma:** Component Set `Checkbox` · `Checked=False|True|Mixed`, `State=Default|Hover|Focus|Error|Disabled`, Boolean `Hint` · Auto Layout horizontal, gap `space-3`, min height `touch-min`; box 22×22, 2px border, radius `radius-sm`.

**Rules:** whole row is the tap target. Group related boxes in a `fieldset` with a `legend`. Use a Switch for settings that apply instantly.
