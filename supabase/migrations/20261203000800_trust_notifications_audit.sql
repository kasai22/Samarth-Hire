-- Notifications, trust & safety, audit, data requests, analytics and rate limits.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  type text not null,
  title_key text not null,
  body_key text not null,
  -- Ids and non-sensitive labels only (PRD §11.1, D-56).
  params jsonb not null default '{}'::jsonb,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  channel public.outbox_channel not null,
  recipient_user_id uuid not null references public.profiles (user_id) on delete cascade,
  template text not null,
  params jsonb not null default '{}'::jsonb,
  -- Prevents repeated messages for duplicate status/webhook events (PRD §11.1).
  dedupe_key text not null unique,
  status public.outbox_status not null default 'queued',
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index notification_outbox_due_idx on public.notification_outbox (next_attempt_at) where status = 'queued';

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_user_id uuid not null references public.profiles (user_id),
  reporter_role public.user_role not null,
  target_type public.report_target not null,
  target_id uuid not null,
  application_id uuid references public.applications (id),
  reason_code text not null,
  description text check (description is null or length(description) <= 1000),
  status public.report_status not null default 'open',
  assigned_to uuid references public.profiles (user_id),
  resolution_note text,
  resolved_by uuid references public.profiles (user_id),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reports_queue_idx on public.reports (status, created_at);
create index reports_target_idx on public.reports (target_type, target_id);
-- One open report per reporter and target.
create unique index reports_one_open_per_reporter on public.reports (reporter_user_id, target_type, target_id)
  where status in ('open', 'investigating');
create trigger reports_touch before update on public.reports for each row execute function app.touch_updated_at();

create table public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles (user_id),
  target_type text not null check (target_type in ('job', 'company', 'candidate', 'employer')),
  target_id uuid not null,
  action public.moderation_action_kind not null,
  reason_code text not null,
  note text,
  report_id uuid references public.reports (id),
  created_at timestamptz not null default now()
);
create index moderation_actions_target_idx on public.moderation_actions (target_type, target_id, created_at);
create trigger moderation_actions_append_only before update or delete on public.moderation_actions
  for each row execute function app.forbid_mutation();

create table public.data_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id),
  type public.data_request_type not null,
  status public.data_request_status not null default 'open',
  notes text check (notes is null or length(notes) <= 1000),
  handled_by uuid references public.profiles (user_id),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index data_requests_queue_idx on public.data_requests (status, created_at);

create table public.exports (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles (user_id),
  report_type text not null,
  filters jsonb not null default '{}'::jsonb,
  purpose text not null check (length(btrim(purpose)) >= 5),
  row_count int not null check (row_count >= 0),
  contains_personal_data boolean not null,
  created_at timestamptz not null default now()
);
create trigger exports_append_only before update or delete on public.exports
  for each row execute function app.forbid_mutation();

create table public.analytics_events (
  id bigint generated always as identity primary key,
  event text not null,
  anon_id text,
  user_ref text, -- salted hash, never a raw user id
  props jsonb not null default '{}'::jsonb,
  app text not null check (app in ('employee', 'portal', 'server')),
  app_version text,
  created_at timestamptz not null default now()
);
create index analytics_events_event_idx on public.analytics_events (event, created_at);

create table public.rate_limits (
  bucket text not null,
  subject_hash text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (bucket, subject_hash, window_start)
);

-- ---------------- audit (append-only, not exposed) ----------------
create table audit.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_kind public.actor_kind not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  before jsonb,
  after jsonb,
  request_id text,
  created_at timestamptz not null default now()
);
create index audit_log_target_idx on audit.audit_log (target_type, target_id, created_at);
create index audit_log_actor_idx on audit.audit_log (actor_id, created_at);

create table audit.data_access_log (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  subject_candidate_id uuid,
  application_id uuid,
  access_kind text not null check (access_kind in ('cv_signed_url', 'admin_profile_view', 'admin_application_view', 'export')),
  created_at timestamptz not null default now()
);

create trigger audit_log_append_only before update or delete on audit.audit_log
  for each row execute function app.forbid_mutation();
create trigger data_access_log_append_only before update or delete on audit.data_access_log
  for each row execute function app.forbid_mutation();
revoke all on all tables in schema audit from public, anon, authenticated;

-- Writes an audit row. Actor comes from the JWT; actor kind from the trusted context or the user's role.
create function app.write_audit(
  p_action text, p_target_type text, p_target_id text, p_before jsonb, p_after jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into audit.audit_log (actor_id, actor_kind, action, target_type, target_id, before, after, request_id)
  values (
    auth.uid(),
    coalesce(
      app.ctx('actor_kind')::public.actor_kind,
      (select p.role::text::public.actor_kind from public.profiles p where p.user_id = auth.uid()),
      'system'
    ),
    p_action, p_target_type, p_target_id, p_before, p_after, app.ctx('request_id')
  );
end $$;

-- Generic row-change audit trigger. TG_ARGV[0] = optional comma-separated column list to watch.
create function app.audit_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_cols text[] := case when tg_nargs > 0 and tg_argv[0] <> '' then string_to_array(tg_argv[0], ',') else null end;
  v_before jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_after jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_id text := coalesce(v_after, v_before) ->> coalesce(tg_argv[1], 'id');
  c text;
  v_changed boolean := tg_op <> 'UPDATE';
begin
  if tg_op = 'UPDATE' then
    if v_cols is null then
      v_changed := v_before is distinct from v_after;
    else
      foreach c in array v_cols loop
        if (v_before -> c) is distinct from (v_after -> c) then v_changed := true; end if;
      end loop;
      v_before := (select jsonb_object_agg(k, v_before -> k) from unnest(v_cols) k);
      v_after := (select jsonb_object_agg(k, v_after -> k) from unnest(v_cols) k);
    end if;
  end if;
  if v_changed then
    perform app.write_audit(lower(tg_op), tg_table_name, v_id, v_before, v_after);
  end if;
  return null;
end $$;

-- Material commercial, configuration, identity and moderation changes (PRD ADMIN-013, PLT-05, EMPLOYER-005).
create trigger packages_audit after insert or update or delete on public.packages
  for each row execute function app.audit_row_change();
create trigger app_settings_audit after insert or update or delete on public.app_settings
  for each row execute function app.audit_row_change('', 'key');
create trigger admin_users_audit after insert or update or delete on public.admin_users
  for each row execute function app.audit_row_change('', 'user_id');
create trigger profiles_status_audit after update on public.profiles
  for each row execute function app.audit_row_change('account_status,status_reason', 'user_id');
create trigger companies_identity_audit after update on public.companies
  for each row execute function app.audit_row_change('name,sector_id,address_line,locality_id,pincode,gstin,contact_email,verification_state,account_status');
create trigger orders_status_audit after update on public.orders
  for each row execute function app.audit_row_change('status,exception_state,fulfilment_status');
create trigger jobs_moderation_audit after update on public.jobs
  for each row execute function app.audit_row_change('status,moderation_reason');
create trigger sectors_audit after insert or update on public.sectors for each row execute function app.audit_row_change();
create trigger job_categories_audit after insert or update on public.job_categories for each row execute function app.audit_row_change();
create trigger localities_audit after insert or update on public.localities for each row execute function app.audit_row_change();
create trigger taxonomy_options_audit after insert or update on public.taxonomy_options for each row execute function app.audit_row_change();
create trigger refunds_audit after insert or update on public.refunds for each row execute function app.audit_row_change();

-- Simple fixed-window rate limiter used by RPCs and API routes. Returns false when over the limit.
create function app.rate_limit(p_bucket text, p_subject text, p_limit int, p_window interval)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / extract(epoch from p_window)) * extract(epoch from p_window));
  v_count int;
begin
  insert into public.rate_limits (bucket, subject_hash, window_start, count)
  values (p_bucket, encode(extensions.digest(p_subject, 'sha256'), 'hex'), v_window, 1)
  on conflict (bucket, subject_hash, window_start) do update set count = public.rate_limits.count + 1
  returning count into v_count;
  return v_count <= p_limit;
end $$;
