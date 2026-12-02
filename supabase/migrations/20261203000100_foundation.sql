-- Samarth foundation: extensions, private schemas, privileges, enums, utility triggers.
-- Enum values MUST match packages/shared/src/enums.ts (verified by packages/db-tests).

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- `app`: private helpers and domain logic (not exposed through the Data API).
-- `audit`: append-only logs (not exposed).
create schema if not exists app;
create schema if not exists audit;
revoke all on schema app from public;
revoke all on schema audit from public;
-- Client roles need USAGE on `app` only so RLS policies can call the helper functions
-- (each helper is granted individually; tables in `app` are never granted to clients).
grant usage on schema app to anon, authenticated, service_role;
grant usage on schema audit to service_role;

-- Least privilege by default: tables/functions created by migrations are NOT automatically
-- reachable by client roles. Every grant is explicit (supabase/migrations/*_rls.sql).
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;
-- Postgres grants EXECUTE on every new function to PUBLIC. A schema-scoped default (IN SCHEMA) cannot
-- remove that global default, so revoke it globally for the migration role. The explicit sweep in
-- *_function_privileges.sql re-checks this after all functions exist.
alter default privileges revoke execute on functions from public;

-- ---------------- enums ----------------
create type public.user_role as enum ('candidate', 'employer', 'admin');
create type public.account_status as enum ('active', 'suspended', 'deletion_requested', 'deleted');
create type public.app_language as enum ('en', 'te');
create type public.admin_role as enum ('super_admin', 'operations', 'finance', 'analyst');
create type public.job_status as enum (
  'draft', 'payment_pending', 'active', 'paused', 'closed', 'expired', 'suspended', 'removed'
);
create type public.application_status as enum (
  'applied', 'shortlisted', 'contacted', 'interview_scheduled', 'selected', 'rejected'
);
create type public.order_status as enum (
  'created', 'pending', 'paid', 'failed', 'cancelled', 'expired', 'refund_pending', 'refunded', 'partially_refunded'
);
create type public.fulfilment_status as enum ('not_required', 'pending', 'fulfilled', 'failed');
create type public.order_exception as enum (
  'none', 'paid_unfulfilled', 'amount_mismatch', 'late_payment', 'duplicate_payment'
);
create type public.package_kind as enum ('single_post', 'featured_addon', 'bundle', 'candidate_database');
create type public.tax_mode as enum ('exclusive', 'inclusive');
create type public.salary_period as enum ('month', 'week', 'day');
create type public.verification_state as enum ('unverified', 'pending', 'verified', 'rejected');
create type public.report_target as enum ('job', 'company', 'candidate');
create type public.report_status as enum ('open', 'investigating', 'resolved', 'dismissed', 'escalated');
create type public.actor_kind as enum ('candidate', 'employer', 'admin', 'system');
create type public.taxonomy_kind as enum (
  'education', 'experience_band', 'availability', 'shift', 'employment_type', 'benefit', 'skill',
  'report_reason', 'job_close_reason', 'moderation_reason'
);
create type public.consent_purpose as enum (
  'privacy_notice', 'terms', 'application_sharing_notice', 'employer_terms', 'future_database_discovery'
);
create type public.file_status as enum ('uploading', 'active', 'replaced', 'deleted');
create type public.scan_status as enum ('not_scanned', 'clean', 'infected');
create type public.payment_txn_status as enum ('created', 'authorized', 'captured', 'failed', 'refunded');
create type public.event_processing_status as enum ('received', 'processed', 'ignored', 'failed');
create type public.refund_status as enum ('requested', 'processing', 'processed', 'failed');
create type public.outbox_channel as enum ('push', 'email');
create type public.outbox_status as enum ('queued', 'sent', 'failed', 'skipped');
create type public.data_request_type as enum ('deletion', 'correction', 'export');
create type public.data_request_status as enum ('open', 'in_progress', 'completed', 'rejected');
create type public.moderation_action_kind as enum ('hide', 'restore', 'remove', 'suspend', 'reactivate', 'warn');

-- ---------------- utility triggers ----------------
create function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Append-only guard for history, audit and event tables.
create function app.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% is append-only', tg_table_schema || '.' || tg_table_name
    using errcode = 'insufficient_privilege';
end $$;

-- Session-scoped context set by trusted server functions (actor, reason, note, correction flag).
create function app.ctx(key text) returns text
language sql stable set search_path = '' as $$
  select nullif(current_setting('samarth.' || key, true), '')
$$;
