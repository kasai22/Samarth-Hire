Placeholder shapes while content loads for more than ~300ms.

**Rules:** mirror the real layout (JobCard, list row, table row). Pulse to `opacity-skeleton-pulse`; slow down under reduced motion. Never show skeletons for longer than 10s — switch to an error EmptyState with Retry.
