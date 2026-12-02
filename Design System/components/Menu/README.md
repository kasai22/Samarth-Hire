A list of actions or choices anchored to a button (row actions, change status, sort).

**Anatomy:** optional group label · items with leading icon and trailing hint/check · separators · destructive item last.

**Rules:** `role="menu"` with arrow-key navigation, Esc closes and returns focus. Disabled items explain why in the trailing hint (“No CV”). Change-status menus use `menuitemradio` and only offer the allowed transitions from the PRD state machine.
