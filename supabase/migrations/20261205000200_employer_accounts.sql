-- Phase E1: employer identity, company profile, verification and the company permission matrix
-- (Enterprise brief §3–4, D-76, D-77, D-79, D-91).
--
-- Company writes now go only through RPCs that check a company permission; clients lose their
-- direct INSERT/UPDATE grants on `companies`. Permissions come from `company_role_permissions`
-- (mirrored in packages/shared/src/company-permissions.ts, parity-tested).

-- ---------------- employer login profile ----------------
create table public.employer_profiles (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) between 1 and 80),
  -- Mobile given at registration; `mobile_verified_at` is set only when Supabase Auth confirms the
  -- number with an OTP (phone change), never by the client (D-77).
  mobile_e164 text check (mobile_e164 is null or mobile_e164 ~ '^\+91[6-9][0-9]{9}$'),
  mobile_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger employer_profiles_touch before update on public.employer_profiles
  for each row execute function app.touch_updated_at();
alter table public.employer_profiles enable row level security;

-- ---------------- company profile fields ----------------
alter table public.companies
  add column legal_name text check (legal_name is null or length(btrim(legal_name)) between 2 and 160),
  add column description text check (description is null or length(description) <= 2000),
  add column registration_type text check (
    registration_type is null or registration_type in ('gstin', 'udyam', 'cin', 'llpin', 'shop_establishment', 'other')),
  add column registration_number text check (
    registration_number is null or length(btrim(registration_number)) between 3 and 40),
  add column verification_submitted_at timestamptz,
  add column verified_at timestamptz,
  add column verified_by uuid references public.profiles (user_id),
  add column verification_note text check (verification_note is null or length(verification_note) <= 1000);

-- ---------------- membership: four roles + status (D-76) ----------------
alter table public.company_members drop constraint company_members_member_role_check;
alter table public.company_members
  add constraint company_members_member_role_check
    check (member_role in ('owner', 'hr_admin', 'recruiter', 'hiring_manager')),
  add column status text not null default 'active' check (status in ('active', 'deactivated')),
  add column invited_by uuid references public.profiles (user_id),
  add column deactivated_at timestamptz,
  add column updated_at timestamptz not null default now();
create trigger company_members_touch before update on public.company_members
  for each row execute function app.touch_updated_at();

create table public.company_role_permissions (
  member_role text not null check (member_role in ('owner', 'hr_admin', 'recruiter', 'hiring_manager')),
  permission text not null,
  primary key (member_role, permission)
);
alter table public.company_role_permissions enable row level security;

insert into public.company_role_permissions (member_role, permission)
select 'owner', p from unnest(array[
  'company.view', 'company.manage', 'team.view', 'team.manage', 'jobs.create', 'jobs.view_all',
  'jobs.manage_all', 'jobs.manage_assigned', 'jobs.publish', 'applications.view_all',
  'applications.view_assigned', 'applications.manage', 'applications.correct', 'interviews.manage',
  'notes.write', 'feedback.write', 'billing.view', 'billing.purchase', 'analytics.view', 'activity.view'
]) p
union all
select 'hr_admin', p from unnest(array[
  'company.view', 'team.view', 'jobs.create', 'jobs.view_all', 'jobs.manage_all', 'jobs.manage_assigned',
  'jobs.publish', 'applications.view_all', 'applications.view_assigned', 'applications.manage',
  'applications.correct', 'interviews.manage', 'notes.write', 'feedback.write', 'billing.view',
  'analytics.view', 'activity.view'
]) p
union all
select 'recruiter', p from unnest(array[
  'company.view', 'team.view', 'jobs.create', 'jobs.manage_assigned', 'jobs.publish',
  'applications.view_assigned', 'applications.manage', 'interviews.manage', 'notes.write', 'feedback.write'
]) p
union all
select 'hiring_manager', p from unnest(array[
  'company.view', 'team.view', 'applications.view_assigned', 'notes.write', 'feedback.write'
]) p;

-- ---------------- verification history (append-only, D-79) ----------------
create table public.company_verification_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  from_state public.verification_state,
  to_state public.verification_state not null,
  actor_id uuid,
  actor_kind public.actor_kind not null,
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index company_verification_events_company_idx on public.company_verification_events (company_id, created_at);
create trigger company_verification_events_append_only before update or delete on public.company_verification_events
  for each row execute function app.forbid_mutation();
alter table public.company_verification_events enable row level security;

create function app.record_company_verification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.company_verification_events (company_id, from_state, to_state, actor_id, actor_kind, note)
  values (
    new.id, old.verification_state, new.verification_state, auth.uid(),
    coalesce(app.ctx('actor_kind'),
             (select p.role::text from public.profiles p where p.user_id = auth.uid()), 'system')::public.actor_kind,
    app.ctx('note')
  );
  return null;
end $$;
create trigger companies_verification_history after update of verification_state on public.companies
  for each row when (old.verification_state is distinct from new.verification_state)
  execute function app.record_company_verification();

-- Wider identity audit (EMPLOYER-005): include the new legal/registration fields.
drop trigger companies_identity_audit on public.companies;
create trigger companies_identity_audit after update on public.companies
  for each row execute function app.audit_row_change(
    'name,legal_name,sector_id,address_line,locality_id,pincode,gstin,registration_type,registration_number,contact_email,contact_phone,website,verification_state,account_status');

-- ---------------- audit: actor role + request correlation id (D-91) ----------------
alter table audit.audit_log add column actor_role text;

/** Request id from the trusted context or the PostgREST request headers (`x-request-id`). */
create function app.request_id() returns text
language plpgsql stable set search_path = '' as $$
declare v text;
begin
  v := app.ctx('request_id');
  if v is null then
    begin
      v := nullif(current_setting('request.headers', true), '')::json ->> 'x-request-id';
    exception when others then
      v := null;
    end;
  end if;
  return left(v, 64);
end $$;

create or replace function app.write_audit(
  p_action text, p_target_type text, p_target_id text, p_before jsonb, p_after jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role;
begin
  select p.role into v_role from public.profiles p where p.user_id = v_uid;
  insert into audit.audit_log (actor_id, actor_kind, actor_role, action, target_type, target_id, before, after, request_id)
  values (
    v_uid,
    coalesce(app.ctx('actor_kind')::public.actor_kind, v_role::text::public.actor_kind, 'system'),
    case v_role
      when 'admin' then (select au.admin_role::text from public.admin_users au where au.user_id = v_uid)
      when 'employer' then (select cm.member_role from public.company_members cm where cm.user_id = v_uid)
      else v_role::text
    end,
    p_action, p_target_type, p_target_id, p_before, p_after, app.request_id()
  );
end $$;

-- ---------------- authorisation helpers ----------------
-- Only ACTIVE memberships count; `p_active_only` also excludes suspended companies (D-50).
create or replace function app.my_company_ids(p_active_only boolean default false) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select cm.company_id
  from public.company_members cm
  join public.companies c on c.id = cm.company_id
  where cm.user_id = auth.uid()
    and cm.status = 'active'
    and (not p_active_only or c.account_status = 'active')
$$;

/** The caller's active role in a company, or null. */
create function app.my_company_role(p_company uuid) returns text
language sql stable security definer set search_path = '' as $$
  select cm.member_role from public.company_members cm
  where cm.company_id = p_company and cm.user_id = auth.uid() and cm.status = 'active'
$$;

/**
 * Company permission check (SQL authority for D-76): active employer profile, active membership,
 * permission in the role matrix and, unless `p_allow_suspended`, an active company (D-50, D-92).
 */
create function app.has_company_permission(p_company uuid, p_permission text, p_allow_suspended boolean default false)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.company_members cm
    join public.companies c on c.id = cm.company_id
    join public.profiles pr on pr.user_id = cm.user_id
    join public.company_role_permissions rp on rp.member_role = cm.member_role and rp.permission = p_permission
    where cm.company_id = p_company
      and cm.user_id = auth.uid()
      and cm.status = 'active'
      and pr.role = 'employer'
      and pr.account_status = 'active'
      and (p_allow_suspended or c.account_status = 'active')
  )
$$;

/** The caller's single company (a person belongs to one company, D-76). */
create function app.my_company_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select cm.company_id from public.company_members cm where cm.user_id = auth.uid() and cm.status = 'active'
$$;

-- In-app inbox row only (portal users have no push devices). Idempotent on p_dedupe.
create function app.notify_inbox(p_user uuid, p_type text, p_params jsonb, p_link text, p_dedupe text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, type, title_key, body_key, params, link, dedupe_key)
  values (p_user, p_type, 'notifications.' || p_type || '.title', 'notifications.' || p_type || '.body',
          coalesce(p_params, '{}'::jsonb), p_link, p_dedupe)
  on conflict (dedupe_key) do nothing
$$;

/** Inbox notification for every active admin who holds a permission (admin alerts, brief §21). */
create function app.notify_admins(p_permission text, p_type text, p_params jsonb, p_link text, p_dedupe text)
returns void
language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, type, title_key, body_key, params, link, dedupe_key)
  select au.user_id, p_type, 'notifications.' || p_type || '.title', 'notifications.' || p_type || '.body',
         coalesce(p_params, '{}'::jsonb), p_link, p_dedupe || ':' || au.user_id
  from public.admin_users au
  join public.profiles pr on pr.user_id = au.user_id
  join public.admin_role_permissions rp on rp.admin_role = au.admin_role and rp.permission = p_permission
  where au.is_active and pr.account_status = 'active'
  on conflict (dedupe_key) do nothing
$$;

-- ---------------- new users: employer profile + registration consents (D-77) ----------------
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role;
  v_admin_role public.admin_role := 'analyst';
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_mobile text := v_meta ->> 'mobile';
  v_terms text := left(nullif(btrim(coalesce(v_meta ->> 'terms_version', '')), ''), 40);
begin
  if coalesce(new.raw_app_meta_data ->> 'role', '') = 'admin' then
    if coalesce(new.email, '') = '' then
      raise exception 'admin accounts require an email address';
    end if;
    v_role := 'admin';
  elsif coalesce(new.phone, '') <> '' and coalesce(new.email, '') = '' then
    v_role := 'candidate';
  elsif coalesce(new.email, '') <> '' then
    v_role := 'employer';
  else
    raise exception 'cannot determine a role for the new user';
  end if;

  insert into public.profiles (user_id, role) values (new.id, v_role);
  insert into public.notification_preferences (user_id) values (new.id);

  if v_role = 'candidate' then
    insert into public.candidate_profiles (user_id, mobile_e164)
    values (new.id, '+' || ltrim(new.phone, '+'));
  elsif v_role = 'admin' then
    if (new.raw_app_meta_data ->> 'admin_role') in ('super_admin', 'operations', 'finance', 'support', 'analyst') then
      v_admin_role := (new.raw_app_meta_data ->> 'admin_role')::public.admin_role;
    end if;
    insert into public.admin_users (user_id, admin_role, invited_by)
    values (new.id, v_admin_role, nullif(new.raw_app_meta_data ->> 'invited_by', '')::uuid);
  else
    -- Registration details are user-supplied labels only (they never grant anything).
    insert into public.employer_profiles (user_id, full_name, mobile_e164)
    values (
      new.id,
      left(coalesce(nullif(btrim(v_meta ->> 'full_name'), ''), split_part(new.email, '@', 1)), 80),
      case when v_mobile ~ '^\+91[6-9][0-9]{9}$' then v_mobile end
    );
    if v_terms is not null then
      insert into public.consents (user_id, purpose, version, granted) values
        (new.id, 'employer_terms', v_terms, true),
        (new.id, 'privacy_notice', v_terms, true);
    end if;
    perform app.track_server('employer_registered', new.id);
  end if;
  return new;
end $$;

-- Verified phone change (Supabase re-verifies with an OTP): candidate mobile, or employer mobile.
create or replace function app.handle_user_phone_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.phone, '') <> '' and new.phone is distinct from old.phone then
    perform set_config('samarth.allow_mobile_sync', 'on', true);
    update public.candidate_profiles set mobile_e164 = '+' || ltrim(new.phone, '+') where user_id = new.id;
    perform set_config('samarth.allow_mobile_sync', 'off', true);
    update public.employer_profiles
    set mobile_e164 = '+' || ltrim(new.phone, '+'), mobile_verified_at = now()
    where user_id = new.id;
  end if;
  return new;
end $$;

-- ---------------- RPCs ----------------
/** Requires a signed-in, active employer; returns the user id. */
create function app.require_employer() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not app.is_employer() then
    raise exception 'not_an_employer' using errcode = 'insufficient_privilege';
  end if;
  return auth.uid();
end $$;

/** Company fields the portal shows (no internal review notes). */
create function app.company_json(p_company uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'name', c.name, 'legal_name', c.legal_name, 'sector_id', c.sector_id,
    'description', c.description, 'website', c.website, 'address_line', c.address_line,
    'locality_id', c.locality_id, 'city_id', l.city_id, 'pincode', c.pincode,
    'contact_person', c.contact_person, 'contact_email', c.contact_email, 'contact_phone', c.contact_phone,
    'registration_type', c.registration_type, 'registration_number', c.registration_number,
    'gstin', c.gstin, 'logo_path', c.logo_path,
    'verification_state', c.verification_state, 'verification_submitted_at', c.verification_submitted_at,
    'verified_at', c.verified_at, 'account_status', c.account_status, 'status_reason', c.status_reason,
    'created_at', c.created_at
  )
  from public.companies c join public.localities l on l.id = c.locality_id
  where c.id = p_company
$$;

/**
 * Everything the portal needs to route and render the signed-in employer: login profile, company,
 * role, permissions and pending invitations addressed to their email.
 */
create function public.employer_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_user auth.users;
  v_ep public.employer_profiles;
  v_cm public.company_members;
  v_suspended boolean;
begin
  select * into v_user from auth.users where id = v_uid;
  select * into v_ep from public.employer_profiles where user_id = v_uid;
  select * into v_cm from public.company_members where user_id = v_uid;
  select c.account_status <> 'active' into v_suspended from public.companies c where c.id = v_cm.company_id;
  return jsonb_build_object(
    'user_id', v_uid,
    'email', v_user.email,
    'email_verified', v_user.email_confirmed_at is not null,
    'full_name', v_ep.full_name,
    'mobile', v_ep.mobile_e164,
    'mobile_verified', v_ep.mobile_verified_at is not null,
    'company', case when v_cm.company_id is not null then app.company_json(v_cm.company_id) end,
    'role', v_cm.member_role,
    'member_status', v_cm.status,
    'company_suspended', coalesce(v_suspended, false),
    'permissions', coalesce((
      select jsonb_agg(rp.permission order by rp.permission)
      from public.company_role_permissions rp
      where rp.member_role = v_cm.member_role and v_cm.status = 'active'
    ), '[]'::jsonb)
  );
end $$;

/** Contact name on the employer's own login profile. */
create function public.update_employer_profile(p_full_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_name text := btrim(coalesce(p_full_name, ''));
begin
  if length(v_name) not between 1 and 80 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', jsonb_build_object('full_name', 'required'));
  end if;
  update public.employer_profiles set full_name = v_name where user_id = v_uid;
  return jsonb_build_object('ok', true);
end $$;

/** Field-level validation of a company payload. Returns {} when valid, else {field: code}. */
create function app.company_errors(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  e jsonb := '{}'::jsonb;
  v text;
begin
  v := btrim(coalesce(p ->> 'name', ''));
  if length(v) not between 2 and 120 then e := e || '{"name":"required"}'; end if;
  v := nullif(btrim(coalesce(p ->> 'legal_name', '')), '');
  if v is not null and length(v) not between 2 and 160 then e := e || '{"legal_name":"invalid"}'; end if;
  if not exists (select 1 from public.sectors s where s.id::text = p ->> 'sector_id' and s.is_active) then
    e := e || '{"sector_id":"required"}';
  end if;
  if length(coalesce(p ->> 'description', '')) > 2000 then e := e || '{"description":"too_long"}'; end if;
  v := nullif(btrim(coalesce(p ->> 'website', '')), '');
  if v is not null and (v !~* '^https?://[^\s/$.?#].[^\s]*$' or length(v) > 200) then
    e := e || '{"website":"invalid"}';
  end if;
  if length(btrim(coalesce(p ->> 'address_line', ''))) not between 1 and 200 then
    e := e || '{"address_line":"required"}';
  end if;
  if not coalesce(case when (p ->> 'locality_id') ~* '^[0-9a-f-]{36}$'
                       then app.is_launch_locality((p ->> 'locality_id')::uuid) end, false) then
    e := e || '{"locality_id":"launch_area"}';
  end if;
  if coalesce(p ->> 'pincode', '') !~ '^[1-9][0-9]{5}$' then e := e || '{"pincode":"invalid"}'; end if;
  if length(btrim(coalesce(p ->> 'contact_person', ''))) not between 1 and 80 then
    e := e || '{"contact_person":"required"}';
  end if;
  if coalesce(p ->> 'contact_email', '') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    e := e || '{"contact_email":"invalid"}';
  end if;
  if coalesce(p ->> 'contact_phone', '') !~ '^\+91[6-9][0-9]{9}$' then e := e || '{"contact_phone":"invalid"}'; end if;
  v := nullif(p ->> 'registration_type', '');
  if v is not null and v not in ('gstin', 'udyam', 'cin', 'llpin', 'shop_establishment', 'other') then
    e := e || '{"registration_type":"invalid"}';
  end if;
  v := nullif(btrim(coalesce(p ->> 'registration_number', '')), '');
  if v is not null and length(v) not between 3 and 40 then e := e || '{"registration_number":"invalid"}'; end if;
  v := nullif(upper(btrim(coalesce(p ->> 'gstin', ''))), '');
  if v is not null and v !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then e := e || '{"gstin":"invalid"}'; end if;
  return e;
end $$;

/**
 * Creates the caller's company (they become its owner) or updates it (company.manage).
 * Returns {ok, company_id, created} or {ok:false, error: validation|forbidden|already_member, fields}.
 */
create function public.save_company_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_errors jsonb := app.company_errors(coalesce(p, '{}'::jsonb));
  v_company uuid;
  v_cm public.company_members;
  v_logo text := nullif(p ->> 'logo_path', '');
begin
  select * into v_cm from public.company_members where user_id = v_uid;
  if v_errors <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', v_errors);
  end if;

  if v_cm.company_id is null then
    insert into public.companies (
      name, legal_name, sector_id, description, website, address_line, locality_id, pincode,
      contact_person, contact_email, contact_phone, registration_type, registration_number, gstin, created_by)
    values (
      btrim(p ->> 'name'), nullif(btrim(coalesce(p ->> 'legal_name', '')), ''), (p ->> 'sector_id')::uuid,
      nullif(btrim(coalesce(p ->> 'description', '')), ''), nullif(btrim(coalesce(p ->> 'website', '')), ''),
      btrim(p ->> 'address_line'), (p ->> 'locality_id')::uuid, p ->> 'pincode',
      btrim(p ->> 'contact_person'), lower(btrim(p ->> 'contact_email')), p ->> 'contact_phone',
      nullif(p ->> 'registration_type', ''), nullif(btrim(coalesce(p ->> 'registration_number', '')), ''),
      nullif(upper(btrim(coalesce(p ->> 'gstin', ''))), ''), v_uid)
    returning id into v_company;
    perform app.write_audit('company.created', 'companies', v_company::text, null, app.company_json(v_company));
    perform app.track_server('company_profile_completed', v_uid);
    return jsonb_build_object('ok', true, 'company_id', v_company, 'created', true);
  end if;

  if not app.has_company_permission(v_cm.company_id, 'company.manage') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  -- A logo must be an object inside this company's own folder of the public logo bucket.
  if v_logo is not null and v_logo not like v_cm.company_id::text || '/%' then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"logo_path":"invalid"}'::jsonb);
  end if;
  update public.companies set
    name = btrim(p ->> 'name'),
    legal_name = nullif(btrim(coalesce(p ->> 'legal_name', '')), ''),
    sector_id = (p ->> 'sector_id')::uuid,
    description = nullif(btrim(coalesce(p ->> 'description', '')), ''),
    website = nullif(btrim(coalesce(p ->> 'website', '')), ''),
    address_line = btrim(p ->> 'address_line'),
    locality_id = (p ->> 'locality_id')::uuid,
    pincode = p ->> 'pincode',
    contact_person = btrim(p ->> 'contact_person'),
    contact_email = lower(btrim(p ->> 'contact_email')),
    contact_phone = p ->> 'contact_phone',
    registration_type = nullif(p ->> 'registration_type', ''),
    registration_number = nullif(btrim(coalesce(p ->> 'registration_number', '')), ''),
    gstin = nullif(upper(btrim(coalesce(p ->> 'gstin', ''))), ''),
    logo_path = case when p ? 'logo_path' then v_logo else logo_path end
  where id = v_cm.company_id;
  return jsonb_build_object('ok', true, 'company_id', v_cm.company_id, 'created', false);
end $$;

/** Sets or clears the company logo (company.manage). The object must be in the company's folder. */
create function public.set_company_logo(p_path text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.my_company_id();
  v_path text := nullif(btrim(coalesce(p_path, '')), '');
begin
  perform app.require_employer();
  if v_company is null or not app.has_company_permission(v_company, 'company.manage') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_path is not null and (v_path not like v_company::text || '/%' or v_path like '%..%' or length(v_path) > 200) then
    return jsonb_build_object('ok', false, 'error', 'invalid_path');
  end if;
  update public.companies set logo_path = v_path where id = v_company;
  perform app.write_audit('company.logo_changed', 'companies', v_company::text, null, jsonb_build_object('logo_path', v_path));
  return jsonb_build_object('ok', true);
end $$;

/**
 * Asks Samarth to verify the company (D-79). Needs company.manage and a verified mobile (D-77).
 * Allowed from Not submitted, Rejected or Information requested.
 */
create function public.submit_company_verification(p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_company uuid := app.my_company_id();
  v_state public.verification_state;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_company is null or not app.has_company_permission(v_company, 'company.manage') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_note is not null and length(v_note) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'note_too_long');
  end if;
  if not exists (select 1 from public.employer_profiles where user_id = v_uid and mobile_verified_at is not null) then
    return jsonb_build_object('ok', false, 'error', 'mobile_not_verified');
  end if;
  select verification_state into v_state from public.companies where id = v_company for update;
  if v_state not in ('unverified', 'rejected', 'info_requested') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  perform set_config('samarth.note', coalesce(v_note, ''), true);
  update public.companies
  set verification_state = 'pending', verification_submitted_at = now()
  where id = v_company;
  perform set_config('samarth.note', '', true);
  perform app.notify_admins('employers.manage', 'admin_verification_requested',
    jsonb_build_object('company_id', v_company), '/employers/' || v_company,
    'verification_requested:' || v_company || ':' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true);
end $$;

/** The company's verification history (company.view). */
create function public.company_verification_history() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_company uuid := app.my_company_id();
begin
  perform app.require_employer();
  if v_company is null or not app.has_company_permission(v_company, 'company.view', true) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('from', e.from_state, 'to', e.to_state, 'note', e.note,
      'actor_kind', e.actor_kind, 'at', e.created_at) order by e.created_at desc, e.id)
    from public.company_verification_events e where e.company_id = v_company
  ), '[]'::jsonb);
end $$;

-- ---------------- RLS ----------------
grant select on public.employer_profiles to authenticated;
create policy employer_profiles_own_read on public.employer_profiles for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.company_role_permissions to authenticated;
create policy company_role_permissions_read on public.company_role_permissions for select to authenticated
  using ((select app.is_employer()) or (select app.has_permission('employers.read')));

grant select on public.company_verification_events to authenticated;
create policy company_verification_events_member_read on public.company_verification_events for select to authenticated
  using ((select app.has_company_permission(company_id, 'company.view', true)));
create policy company_verification_events_admin_read on public.company_verification_events for select to authenticated
  using ((select app.has_permission('employers.read')));

-- Company writes go through save_company_profile / admin RPCs only.
revoke insert, update on public.companies from authenticated;
drop policy companies_employer_insert on public.companies;
drop policy companies_member_update on public.companies;

-- Logo uploads: only members who may manage the company profile.
drop policy company_logos_member_write on storage.objects;
drop policy company_logos_member_delete on storage.objects;
create policy company_logos_member_write on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-logos'
    and coalesce(case when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then app.has_company_permission(((storage.foldername(name))[1])::uuid, 'company.manage') end, false)
  );
create policy company_logos_member_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'company-logos'
    and coalesce(case when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then app.has_company_permission(((storage.foldername(name))[1])::uuid, 'company.manage') end, false)
  );

-- ---------------- privileges ----------------
revoke execute on function app.record_company_verification(), app.notify_inbox(uuid, text, jsonb, text, text),
  app.notify_admins(text, text, jsonb, text, text), app.company_json(uuid), app.company_errors(jsonb),
  app.require_employer(), app.request_id()
  from public, anon, authenticated;
revoke execute on function app.my_company_role(uuid), app.my_company_id(),
  app.has_company_permission(uuid, text, boolean) from public, anon;
-- RLS policies call these.
grant execute on function app.my_company_role(uuid), app.my_company_id(),
  app.has_company_permission(uuid, text, boolean) to authenticated;
revoke execute on function public.employer_me(), public.update_employer_profile(text),
  public.save_company_profile(jsonb), public.set_company_logo(text), public.submit_company_verification(text),
  public.company_verification_history() from public, anon;
grant execute on function public.employer_me(), public.update_employer_profile(text),
  public.save_company_profile(jsonb), public.set_company_logo(text), public.submit_company_verification(text),
  public.company_verification_history() to authenticated;
grant all on public.employer_profiles, public.company_role_permissions, public.company_verification_events to service_role;
grant execute on all functions in schema app to service_role;
