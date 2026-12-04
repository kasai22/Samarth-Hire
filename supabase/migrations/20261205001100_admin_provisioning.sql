-- D-108 fix: provisioning the Admin through Supabase's Auth admin API.
--
-- GoTrue's admin "create user" inserts the auth.users row with provider-only app_metadata and sets
-- the requested app_metadata in a later UPDATE of the same transaction, so the AFTER INSERT role
-- trigger never saw role = 'admin' and created an employer. scripts/bootstrap-admin.mjs now first
-- registers a one-time claim here (service role only): the email plus a random nonce that it also
-- passes in the new user's user_metadata. The trigger grants the Admin role only when both match an
-- unexpired claim, and consumes the claim. Nobody else can read or write this table, so public
-- registration still cannot create an admin, even by copying the metadata key.

create table public.admin_provisioning (
  email text primary key check (email = lower(email) and length(email) between 3 and 320),
  nonce text not null check (length(nonce) >= 32),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes'
);
alter table public.admin_provisioning enable row level security;
revoke all on table public.admin_provisioning from public, anon, authenticated;
grant select, insert, delete on table public.admin_provisioning to service_role;

/** Consumes a matching, unexpired provisioning claim; true when one was found. */
create function app.claim_admin_provisioning(p_email text, p_nonce text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_found boolean;
begin
  if p_email is null or p_nonce is null or length(p_nonce) < 32 then
    return false;
  end if;
  delete from public.admin_provisioning ap
  where ap.email = lower(p_email) and ap.nonce = p_nonce and ap.expires_at > now()
  returning true into v_found;
  return coalesce(v_found, false);
end $$;
revoke execute on function app.claim_admin_provisioning(text, text) from public, anon, authenticated;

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
  -- Admin only from server-side provisioning: a one-time claim registered with the service role
  -- (GoTrue's admin API writes app_metadata in a later UPDATE, so the claim is what the INSERT sees),
  -- or app_metadata present at insert (direct server inserts). Client metadata alone never grants it.
  if coalesce(new.raw_app_meta_data ->> 'role', '') = 'admin'
     or app.claim_admin_provisioning(new.email, new.raw_user_meta_data ->> 'admin_provisioning_nonce') then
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
