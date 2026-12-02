Android surface for filters, sort, pickers and short secondary tasks.

**Anatomy:** handle · title row with close · scrollable content · sticky footer actions.

**Rules:** max height 90%; drag-to-dismiss and scrim tap close it unless there are unsaved changes (then confirm). Primary footer button states the outcome (“Show 24 jobs”). Animate in with `duration-slow` + `ease-enter`.
