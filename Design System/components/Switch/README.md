Turns a setting on or off immediately — no Save button.

**Consumer provides:** label, optional hint, checked, disabled.

**Figma:** Component Set `Switch` · `On=False|True`, `State=Default|Focus|Disabled` · track 48×28, thumb 18; settings row Auto Layout horizontal, space-between, min height `touch-min`.

**Rules:** label states what is on (“Application updates”), not a question. Use `role="switch"`. If turning a switch on needs OS permission (push), request it right after the toggle and revert the switch if denied, with an inline Banner explaining.
