-- Admin operations (release candidate Phase 1): enum values used by 20261206000200_admin_operations.sql.
-- Kept in their own migration: a new enum value cannot be used in the transaction that adds it.
-- Values MUST match packages/shared/src/enums.ts (parity-tested).

-- A checkout whose redirect was verified but whose webhook has not arrived in time (reconciliation queue).
alter type public.order_exception add value if not exists 'webhook_delayed';
