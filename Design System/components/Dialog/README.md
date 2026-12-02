Interrupts to confirm a consequential action or capture a short decision.

**Variants:** destructive confirmation (`role="alertdialog"`, danger icon, `sm-btn--destructive`) · informational/confirm (brand icon, primary button).

**Figma:** `Dialog` Auto Layout vertical, width `dialog-w`, padding `space-6`, radius `radius-lg`, `shadow-sheet` over `scrim`; actions row right-aligned, gap `space-3`.

**Rules:** title is a question naming the object (“Hide ‘Warehouse Helper’?”); body states the consequence and how to undo; the confirm button repeats the verb. Focus goes to the least destructive action; Esc closes; focus returns to the trigger. On Android, prefer BottomSheet for anything longer than two lines.
