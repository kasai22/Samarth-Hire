Lists records on employer/admin web: applicants, jobs, orders, users, reports.

**Anatomy:** toolbar (title, search, filters, bulk/export actions) · sticky header with sortable columns (`aria-sort`) · rows with select checkbox, primary cell (avatar + name + sub text), status badge (sm), numeric columns right-aligned with tabular figures, row action menu · pagination footer.

**States:** loading (5 skeleton rows) · empty (EmptyState inside the table frame) · selected rows (`selected-bg`, bulk bar replaces toolbar) · error (Banner above).

**Rules:** row click opens detail; checkboxes and menus stop propagation. Exports of personal data require confirmation and are logged (BRD). Under 1024px collapse to card list.
