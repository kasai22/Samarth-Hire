-- D-109 (approved 2026-12-04): one Admin role with full administrative permissions in the MVP.
-- Admin stays web-only on the admin host with TOTP MFA (D-107). Backend authorisation is unchanged:
-- every admin RPC and RLS policy still calls app.has_permission(<permission>), which requires an
-- active admin at aal2; the role -> permission matrix now has exactly one role. There is no admin
-- user management in the MVP: the single Admin is provisioned with scripts/bootstrap-admin.mjs
-- (D-108) and the console's invite / role / deactivate RPCs are withdrawn from clients.

-- ---------------- accounts: one role ----------------
update public.admin_users set admin_role = 'admin' where admin_role <> 'admin';
alter table public.admin_users alter column admin_role set default 'admin';
alter table public.admin_users add constraint admin_users_single_role check (admin_role = 'admin');

-- ---------------- permission matrix: every permission, except managing other admins ----------------
insert into public.admin_role_permissions (admin_role, permission)
select distinct 'admin'::public.admin_role, rp.permission
from public.admin_role_permissions rp
where rp.permission <> 'admins.manage'
on conflict do nothing;
delete from public.admin_role_permissions where admin_role <> 'admin' or permission = 'admins.manage';
alter table public.admin_role_permissions add constraint admin_role_permissions_single_role check (admin_role = 'admin');

-- ---------------- new admins: always the single role ----------------
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role;
  v_admin_role public.admin_role := 'admin';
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
    -- D-109: one Admin role. Any admin_role in app_metadata is ignored.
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

create or replace function app.is_assignable_admin_role(p_role text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_role, '') = 'admin'
$$;

create or replace function app.active_super_admins() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.admin_users au
  join public.profiles p on p.user_id = au.user_id and p.account_status = 'active'
  where au.admin_role = 'admin' and au.is_active
$$;

-- ---------------- admin user management is not part of the MVP ----------------
-- Kept (not dropped) so a later multi-admin version can return to them; no client may call them.
revoke execute on function public.admin_users_list(),
  public.admin_authorize_invite(text, text, text), public.admin_set_admin_role(uuid, text, text),
  public.admin_set_admin_active(uuid, boolean, text) from public, anon, authenticated;
