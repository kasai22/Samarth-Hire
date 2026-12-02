-- Identity, roles and authorisation helpers (ARCHITECTURE §6).

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null,
  account_status public.account_status not null default 'active',
  preferred_language public.app_language not null default 'en',
  status_reason text,
  status_changed_by uuid,
  status_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_role_status_idx on public.profiles (role, account_status);

create table public.admin_users (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  admin_role public.admin_role not null default 'analyst',
  is_active boolean not null default true,
  mfa_required boolean not null default true,
  invited_by uuid references public.profiles (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Append-only consent records; the latest row per (user, purpose) wins.
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  purpose public.consent_purpose not null,
  version text not null check (length(version) between 1 and 40),
  granted boolean not null,
  created_at timestamptz not null default now()
);
create index consents_user_purpose_idx on public.consents (user_id, purpose, created_at desc);

create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  expo_push_token text not null unique check (length(expo_push_token) between 10 and 300),
  platform text not null default 'android' check (platform in ('android')),
  app_version text,
  last_seen_at timestamptz not null default now(),
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);
create index device_tokens_user_idx on public.device_tokens (user_id) where disabled_at is null;

create table public.notification_preferences (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  push_application_updates boolean not null default true,
  push_account boolean not null default true,
  email_new_application boolean not null default true,
  email_job_expiry boolean not null default true,
  updated_at timestamptz not null default now()
);

create trigger profiles_touch before update on public.profiles for each row execute function app.touch_updated_at();
create trigger admin_users_touch before update on public.admin_users for each row execute function app.touch_updated_at();
create trigger notification_preferences_touch before update on public.notification_preferences for each row execute function app.touch_updated_at();
create trigger consents_append_only before update or delete on public.consents for each row execute function app.forbid_mutation();

-- Role is permanent once assigned.
create function app.guard_profile_role() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.role is distinct from old.role then
    raise exception 'profile role cannot change' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger profiles_role_immutable before update on public.profiles for each row execute function app.guard_profile_role();

-- ---------------- authorisation helpers (used by RLS) ----------------
create function app.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where user_id = auth.uid()
$$;

create function app.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select account_status = 'active' from public.profiles where user_id = auth.uid()), false)
$$;

create function app.is_candidate() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role = 'candidate' and account_status = 'active'
  )
$$;

create function app.is_employer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role = 'employer' and account_status = 'active'
  )
$$;

-- Admin permission check: active admin + active profile + permission in matrix + MFA (aal2) session.
create function app.has_permission(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    and exists (
      select 1
      from public.admin_users au
      join public.profiles pr on pr.user_id = au.user_id
      join public.admin_role_permissions rp on rp.admin_role = au.admin_role
      where au.user_id = auth.uid()
        and au.is_active
        and pr.role = 'admin'
        and pr.account_status = 'active'
        and rp.permission = p_permission
    )
$$;

grant execute on function app.my_role(), app.is_active_user(), app.is_candidate(), app.is_employer(),
  app.has_permission(text), app.is_launch_locality(uuid), app.is_taxonomy_code(public.taxonomy_kind, text),
  app.are_taxonomy_codes(public.taxonomy_kind, text[]), app.ctx(text)
  to anon, authenticated, service_role;

-- ---------------- Custom Access Token Hook ----------------
-- Adds routing claims. Sensitive writes re-check profiles.account_status in SQL, so a
-- suspension takes effect even before the token expires.
create function public.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_claims jsonb := coalesce(event -> 'claims', '{}'::jsonb);
  v_role public.user_role;
  v_status public.account_status;
  v_admin_role public.admin_role;
begin
  select p.role, p.account_status into v_role, v_status
  from public.profiles p where p.user_id = (event ->> 'user_id')::uuid;
  if found then
    v_claims := jsonb_set(v_claims, '{user_role}', to_jsonb(v_role::text));
    v_claims := jsonb_set(v_claims, '{account_status}', to_jsonb(v_status::text));
    select au.admin_role into v_admin_role
    from public.admin_users au where au.user_id = (event ->> 'user_id')::uuid and au.is_active;
    if found then
      v_claims := jsonb_set(v_claims, '{admin_role}', to_jsonb(v_admin_role::text));
    end if;
  end if;
  return jsonb_set(event, '{claims}', v_claims);
end $$;
revoke execute on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
