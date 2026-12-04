-- Enterprise employer & admin platform: enum values (D-79, D-80, D-81).
-- Kept in their own migration: a new enum value cannot be used in the transaction that adds it.
-- Values MUST match packages/shared/src/enums.ts (parity-tested).

-- Company verification (D-79): Submitted = pending; new review states.
alter type public.verification_state add value if not exists 'under_review' after 'pending';
alter type public.verification_state add value if not exists 'info_requested' after 'under_review';

-- Admin roles (D-80): support team. `analyst` stays valid for existing rows.
alter type public.admin_role add value if not exists 'support';

-- Refunds (D-81): an approver can turn a request down.
alter type public.refund_status add value if not exists 'rejected';
