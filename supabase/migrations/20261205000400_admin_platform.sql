-- Phase A1: admin platform foundation (Enterprise brief §13, D-80, D-90).
--
-- Adds the Support role's permissions and the new refund-request / support-case permissions, admin
-- display names, the admin's own context (admin_me) and admin user management (role changes and
-- deactivation, never on oneself, always leaving an active Super Admin). Admin creation itself uses
-- the service role after admin_authorize_invite() has checked and audited the request (D-90).

-- ---------------- permission matrix (mirrored in packages/shared/src/permissions.ts) ----------------
insert into public.admin_role_permissions (admin_role, permission)
select 'super_admin'::public.admin_role, p from unnest(array['refunds.request', 'support.read', 'support.manage']) p
union all
select 'operations'::public.admin_role, 'support.read'
union all
select 'finance'::public.admin_role, p from unnest(array['refunds.request', 'support.read']) p
union all
select 'support'::public.admin_role, p from unnest(array[
  'dashboard.view', 'analytics.view', 'candidates.read', 'employers.read', 'jobs.read',
  'refunds.request', 'support.read', 'support.manage'
]) p
on conflict do nothing;

-- ---------------- admin accounts ----------------
alter table public.admin_users
  add column full_name text check (full_name is null or length(btrim(full_name)) between 1 and 80),
  add column deactivated_at timestamptz,
  add column deactivated_by uuid references public.profiles (user_id);

-- Roles that can be assigned from the console (`analyst` stays valid for old rows only, D-80).
create function app.is_assignable_admin_role(p_role text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_role, '') in ('super_admin', 'operations', 'finance', 'support')
$$;

-- New admins: also keep the display name given at creation.
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role;
  v_admin_role public.admin_role := 'analyst';
  v_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_mobile text := v_meta ->> 'mobile';
  v_terms text := left(nullif(btrim(coalesce(v_meta ->> 'terms_version', '')), ''), 40);
  v_name text := left(nullif(btrim(coalesce(v_meta ->> 'full_name', '')), ''), 80);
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
    insert into public.admin_users (user_id, admin_role, invited_by, full_name)
    values (new.id, v_admin_role, nullif(new.raw_app_meta_data ->> 'invited_by', '')::uuid, v_name);
  else
    -- Registration details are user-supplied labels only (they never grant anything).
    insert into public.employer_profiles (user_id, full_name, mobile_e164)
    values (
      new.id,
      coalesce(v_name, left(split_part(new.email, '@', 1), 80)),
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

/**
 * The signed-in admin's live record (role, active flag, permissions, assurance level). Works before
 * MFA so sign-in can refuse a deactivated admin early; data RPCs still require aal2.
 */
create function public.admin_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_au public.admin_users;
begin
  select au.* into v_au from public.admin_users au
  join public.profiles p on p.user_id = au.user_id and p.role = 'admin' and p.account_status = 'active'
  where au.user_id = v_uid;
  if v_au.user_id is null then
    return jsonb_build_object('is_admin', false);
  end if;
  return jsonb_build_object(
    'is_admin', true,
    'user_id', v_uid,
    'email', (select u.email from auth.users u where u.id = v_uid),
    'full_name', v_au.full_name,
    'role', v_au.admin_role,
    'is_active', v_au.is_active,
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'permissions', case when v_au.is_active then coalesce((
      select jsonb_agg(rp.permission order by rp.permission)
      from public.admin_role_permissions rp where rp.admin_role = v_au.admin_role), '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;

/** Admin users with MFA status (admins.manage). */
create function public.admin_users_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission('admins.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', au.user_id, 'email', u.email, 'full_name', au.full_name, 'role', au.admin_role,
      'is_active', au.is_active, 'created_at', au.created_at, 'deactivated_at', au.deactivated_at,
      'last_sign_in_at', u.last_sign_in_at,
      'password_set', u.email_confirmed_at is not null and u.last_sign_in_at is not null,
      'mfa_enrolled', exists (select 1 from auth.mfa_factors f where f.user_id = au.user_id and f.status::text = 'verified'),
      'invited_by', (select a2.full_name from public.admin_users a2 where a2.user_id = au.invited_by),
      'is_me', au.user_id = auth.uid())
      order by au.is_active desc, au.admin_role, u.email)
    from public.admin_users au join auth.users u on u.id = au.user_id
  ), '[]'::jsonb);
end $$;

/**
 * Checks and audits an admin invitation before the server creates the account with the service
 * role (D-90). Returns {ok} or {ok:false, error: validation|exists|rate_limited}.
 */
create function public.admin_authorize_invite(p_email text, p_role text, p_full_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_full_name, ''));
  v_fields jsonb := '{}'::jsonb;
begin
  if not app.has_permission('admins.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    v_fields := v_fields || '{"email":"invalid"}';
  end if;
  if not app.is_assignable_admin_role(p_role) then
    v_fields := v_fields || '{"role":"invalid"}';
  end if;
  if length(v_name) not between 1 and 80 then
    v_fields := v_fields || '{"full_name":"required"}';
  end if;
  if v_fields <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', v_fields);
  end if;
  if exists (select 1 from auth.users u where lower(u.email) = v_email) then
    return jsonb_build_object('ok', false, 'error', 'exists');
  end if;
  if not app.rate_limit('admin_invite', auth.uid()::text, 20, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  perform app.write_audit('admin.invite_authorized', 'admin_users', v_email, null,
    jsonb_build_object('email', v_email, 'role', p_role, 'full_name', v_name));
  return jsonb_build_object('ok', true, 'email', v_email);
end $$;

create function app.active_super_admins() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.admin_users au
  join public.profiles p on p.user_id = au.user_id and p.account_status = 'active'
  where au.admin_role = 'super_admin' and au.is_active
$$;

/** Changes another admin's role (admins.manage); never one's own; keeps an active Super Admin. */
create function public.admin_set_admin_role(p_user uuid, p_role text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_au public.admin_users;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not app.has_permission('admins.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  select * into v_au from public.admin_users where user_id = p_user for update;
  if v_au.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_user = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'self');
  end if;
  if not app.is_assignable_admin_role(p_role) then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"role":"invalid"}'::jsonb);
  end if;
  if length(v_reason) not between 3 and 500 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"reason":"required"}'::jsonb);
  end if;
  if v_au.admin_role::text = p_role then
    return jsonb_build_object('ok', true);
  end if;
  update public.admin_users set admin_role = p_role::public.admin_role where user_id = p_user;
  if app.active_super_admins() = 0 then
    raise exception 'at least one active super admin is required' using errcode = 'check_violation';
  end if;
  perform set_config('samarth.reason', v_reason, true);
  perform app.write_audit('admin.role_changed', 'admin_users', p_user::text,
    jsonb_build_object('role', v_au.admin_role), jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true);
end $$;

/** Deactivates or reactivates another admin (admins.manage) with a reason. */
create function public.admin_set_admin_active(p_user uuid, p_active boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_au public.admin_users;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if not app.has_permission('admins.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  select * into v_au from public.admin_users where user_id = p_user for update;
  if v_au.user_id is null or p_active is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_user = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'self');
  end if;
  if length(v_reason) not between 3 and 500 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"reason":"required"}'::jsonb);
  end if;
  if v_au.is_active = p_active then
    return jsonb_build_object('ok', true);
  end if;
  update public.admin_users
  set is_active = p_active,
      deactivated_at = case when p_active then null else now() end,
      deactivated_by = case when p_active then null else auth.uid() end
  where user_id = p_user;
  if app.active_super_admins() = 0 then
    raise exception 'at least one active super admin is required' using errcode = 'check_violation';
  end if;
  perform set_config('samarth.reason', v_reason, true);
  perform app.write_audit(case when p_active then 'admin.reactivated' else 'admin.deactivated' end,
    'admin_users', p_user::text, jsonb_build_object('is_active', v_au.is_active), jsonb_build_object('is_active', p_active));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.is_assignable_admin_role(text), app.active_super_admins() from public, anon, authenticated;
revoke execute on function public.admin_me(), public.admin_users_list(),
  public.admin_authorize_invite(text, text, text), public.admin_set_admin_role(uuid, text, text),
  public.admin_set_admin_active(uuid, boolean, text) from public, anon;
grant execute on function public.admin_me(), public.admin_users_list(),
  public.admin_authorize_invite(text, text, text), public.admin_set_admin_role(uuid, text, text),
  public.admin_set_admin_active(uuid, boolean, text) to authenticated;
grant execute on all functions in schema app to service_role;
