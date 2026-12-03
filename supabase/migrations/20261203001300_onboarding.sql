-- Employee app S1: onboarding, the profile-completion gate, referral attribution, CV activation and
-- product analytics (Docs/architecture/EMPLOYEE_APP_GAP_ANALYSIS.md; decisions D-65…D-70).
--
-- Gate (D-65): a candidate reaches the marketplace only when `completed_at` is set AND every field in
-- app_settings 'profile.required_fields' is still present. Enforced here, not only in the app.

-- ---------------- vocabulary ----------------
-- New enum values are only *referenced* below inside plpgsql bodies (resolved at call time), never
-- used in this transaction, as Postgres requires.
alter type public.taxonomy_kind add value if not exists 'education_stream';
alter type public.consent_purpose add value if not exists 'age_18_plus';

-- ---------------- geography ----------------
alter table public.cities add column district text check (district is null or length(btrim(district)) between 1 and 80);

-- ---------------- candidate profile: onboarding fields ----------------
-- Not added on purpose: gender, date of birth (D-68). An 18+ self-confirmation is a consent row.
alter table public.candidate_profiles
  add column pincode text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  add column education_stream_code text,
  add column institution_name text check (institution_name is null or length(btrim(institution_name)) between 1 and 120),
  add column preferred_role text check (preferred_role is null or length(btrim(preferred_role)) between 1 and 80),
  add column employment_type_codes text[] not null default '{}' check (cardinality(employment_type_codes) <= 6),
  add column preferred_locality_ids uuid[] not null default '{}' check (cardinality(preferred_locality_ids) <= 5),
  add column previous_job_title text check (previous_job_title is null or length(btrim(previous_job_title)) between 1 and 80),
  add column previous_sector_id uuid references public.sectors (id),
  add column onboarding_step text not null default 'personal' check (onboarding_step in (
    'personal', 'location', 'education', 'preferences', 'experience', 'salary', 'cv', 'referral', 'review', 'done'
  ));

create or replace function app.validate_candidate_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.mobile_e164 is distinct from old.mobile_e164
     and coalesce(app.ctx('allow_mobile_sync'), 'off') <> 'on' then
    raise exception 'mobile number changes require OTP verification' using errcode = 'insufficient_privilege';
  end if;
  if new.locality_id is not null and not app.is_launch_locality(new.locality_id) then
    raise exception 'locality must be an active launch-city locality' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(new.preferred_locality_ids) l where not app.is_launch_locality(l)) then
    raise exception 'preferred locations must be active launch-city localities' using errcode = 'check_violation';
  end if;
  if new.education_code is not null and not app.is_taxonomy_code('education', new.education_code) then
    raise exception 'unknown education code' using errcode = 'check_violation';
  end if;
  if new.education_stream_code is not null
     and not app.is_taxonomy_code('education_stream'::public.taxonomy_kind, new.education_stream_code) then
    raise exception 'unknown education stream code' using errcode = 'check_violation';
  end if;
  if new.experience_code is not null and not app.is_taxonomy_code('experience_band', new.experience_code) then
    raise exception 'unknown experience code' using errcode = 'check_violation';
  end if;
  if new.availability_code is not null and not app.is_taxonomy_code('availability', new.availability_code) then
    raise exception 'unknown availability code' using errcode = 'check_violation';
  end if;
  if not app.are_taxonomy_codes('skill', new.skill_codes) then
    raise exception 'unknown skill code' using errcode = 'check_violation';
  end if;
  if not app.are_taxonomy_codes('shift', new.shift_codes) then
    raise exception 'unknown shift code' using errcode = 'check_violation';
  end if;
  if not app.are_taxonomy_codes('employment_type', new.employment_type_codes) then
    raise exception 'unknown employment type code' using errcode = 'check_violation';
  end if;
  -- A fresher has no previous job (the onboarding form hides those fields).
  if new.experience_code = 'fresher' then
    new.previous_job_title := null;
    new.previous_sector_id := null;
    new.experience_years := null;
  end if;
  return new;
end $$;

-- Client-editable profile columns (system columns such as completed_at stay server-only).
grant update (
  pincode, education_stream_code, institution_name, preferred_role, employment_type_codes,
  preferred_locality_ids, previous_job_title, previous_sector_id, onboarding_step
) on public.candidate_profiles to authenticated;

-- ---------------- completion rules (configurable, D-65) ----------------
insert into public.app_settings (key, value, is_public, description) values
  ('profile.required_fields',
   '["full_name","locality","education","preferred_category","experience","availability","age_confirmation"]',
   true, 'Fields a candidate must complete before the marketplace opens (D-65). Known names only.'),
  ('referral.max_account_age_days', '30', false,
   'A referral code can be added only by a candidate whose account is younger than this (D-67)'),
  ('analytics.user_salt', to_jsonb(encode(extensions.gen_random_bytes(24), 'hex')), false,
   'Salt for hashing user ids in analytics_events. Never exposed.')
on conflict (key) do nothing;

/** Required fields the candidate is still missing, by configured name. Empty array = complete data. */
create function app.profile_missing_fields(p_user uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_required text[];
  v_p public.candidate_profiles;
  v_missing text[] := '{}';
  v_age boolean;
begin
  select coalesce(array(select jsonb_array_elements_text(s.value)), '{}') into v_required
  from public.app_settings s where s.key = 'profile.required_fields';
  if v_required is null then
    v_required := array['full_name','locality','education','preferred_category','experience','availability','age_confirmation'];
  end if;
  select * into v_p from public.candidate_profiles where user_id = p_user;
  if not found then
    return array['profile'];
  end if;
  if 'full_name' = any (v_required) and coalesce(btrim(v_p.full_name), '') = '' then
    v_missing := array_append(v_missing, 'full_name');
  end if;
  if 'locality' = any (v_required) and v_p.locality_id is null then
    v_missing := array_append(v_missing, 'locality');
  end if;
  if 'education' = any (v_required) and v_p.education_code is null then
    v_missing := array_append(v_missing, 'education');
  end if;
  if 'preferred_category' = any (v_required)
     and not exists (select 1 from public.candidate_preferred_categories c where c.candidate_id = p_user) then
    v_missing := array_append(v_missing, 'preferred_category');
  end if;
  if 'experience' = any (v_required) and v_p.experience_code is null then
    v_missing := array_append(v_missing, 'experience');
  end if;
  if 'availability' = any (v_required) and (
       v_p.availability_code is null or (v_p.availability_code = 'other_date' and v_p.available_from is null)) then
    v_missing := array_append(v_missing, 'availability');
  end if;
  if 'age_confirmation' = any (v_required) then
    select c.granted into v_age from public.consents c
    where c.user_id = p_user and c.purpose = 'age_18_plus'::public.consent_purpose
    order by c.created_at desc limit 1;
    if not coalesce(v_age, false) then
      v_missing := array_append(v_missing, 'age_confirmation');
    end if;
  end if;
  return v_missing;
end $$;

create function app.is_profile_complete(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  return exists (select 1 from public.candidate_profiles where user_id = p_user and completed_at is not null)
    and cardinality(app.profile_missing_fields(p_user)) = 0;
end $$;

/** The marketplace gate used by the public jobs view and marketplace RPCs. */
create function app.can_browse_jobs() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.user_role;
begin
  select role into v_role from public.profiles where user_id = auth.uid() and account_status = 'active';
  if v_role is null then
    return false;
  elsif v_role = 'candidate' then
    return app.is_profile_complete(auth.uid());
  end if;
  -- Employers and admins may see what candidates see (previews, moderation).
  return true;
end $$;

-- Recreate the discovery view behind the gate (same columns as before).
create or replace view public.public_jobs with (security_barrier = true) as
select
  j.id,
  j.title,
  j.sector_id,
  j.category_id,
  j.description,
  j.vacancies,
  j.employment_type_code,
  case when j.salary_disclosed then j.salary_min end as salary_min,
  case when j.salary_disclosed then j.salary_max end as salary_max,
  case when j.salary_disclosed then j.salary_period end as salary_period,
  j.salary_disclosed,
  j.city_id,
  j.locality_id,
  j.address_text,
  j.education_min_code,
  j.experience_code,
  j.shift_codes,
  j.shift_timing,
  j.working_hours,
  j.benefit_codes,
  j.benefits_other,
  j.skill_codes,
  j.application_deadline,
  j.published_at,
  j.expires_at,
  (j.featured_until is not null and j.featured_until > now()) as is_featured,
  c.id as company_id,
  c.name as company_name,
  c.logo_path as company_logo_path,
  (c.verification_state = 'verified') as company_verified,
  j.search_doc
from public.jobs j
join public.companies c on c.id = j.company_id
join public.cities ci on ci.id = j.city_id
where j.status = 'active'
  and j.expires_at > now()
  and c.account_status = 'active'
  and ci.is_active
  and ci.is_launch_city
  and (select app.can_browse_jobs());
-- No guest browsing any more (D-65 supersedes EMP-002).
revoke all on public.public_jobs from anon;
grant select on public.public_jobs to authenticated;

-- ---------------- onboarding RPCs ----------------
/** Gate state for the app's root router. */
create function public.my_profile_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_p public.candidate_profiles;
  v_missing text[];
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  select * into v_p from public.candidate_profiles where user_id = v_uid;
  v_missing := app.profile_missing_fields(v_uid);
  return jsonb_build_object(
    'complete', v_p.completed_at is not null and cardinality(v_missing) = 0,
    'completed_at', v_p.completed_at,
    'onboarding_step', v_p.onboarding_step,
    'missing', to_jsonb(v_missing)
  );
end $$;

/** Replaces the candidate's preferred categories atomically (1–5 active categories). */
create function public.set_preferred_categories(p_category_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[] := array(select distinct x from unnest(coalesce(p_category_ids, '{}')) x);
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  if cardinality(v_ids) > 5 then
    raise exception 'too_many_categories' using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from unnest(v_ids) x
    where not exists (select 1 from public.job_categories c where c.id = x and c.is_active)
  ) then
    raise exception 'unknown_category' using errcode = 'check_violation';
  end if;
  delete from public.candidate_preferred_categories where candidate_id = v_uid and not (category_id = any (v_ids));
  insert into public.candidate_preferred_categories (candidate_id, category_id)
  select v_uid, x from unnest(v_ids) x
  on conflict do nothing;
end $$;

/** Records the 18+ self-confirmation (D-68). Append-only like every consent. */
create function public.confirm_age_18_plus(p_confirmed boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  insert into public.consents (user_id, purpose, version, granted)
  values (auth.uid(), 'age_18_plus'::public.consent_purpose, 'v1', coalesce(p_confirmed, false));
end $$;

-- ---------------- referral codes and attribution (D-67; rewards ledger arrives in S7) ----------------
create table public.referral_codes (
  user_id uuid primary key references public.candidate_profiles (user_id) on delete cascade,
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{7}$'),
  created_at timestamptz not null default now()
);

create type public.referral_status as enum ('pending', 'eligible', 'held', 'rejected');

-- One attribution per candidate (the referee is the primary key). Written only by the RPC below.
create table public.referral_attributions (
  referee_id uuid primary key references public.candidate_profiles (user_id) on delete cascade,
  referrer_id uuid not null references public.candidate_profiles (user_id) on delete cascade,
  code text not null,
  status public.referral_status not null default 'pending',
  status_reason text,
  eligible_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint no_self_referral check (referee_id <> referrer_id)
);
create index referral_attributions_referrer_idx on public.referral_attributions (referrer_id, status);
create trigger referral_attributions_touch before update on public.referral_attributions
  for each row execute function app.touch_updated_at();

alter table public.referral_codes enable row level security;
alter table public.referral_attributions enable row level security;
revoke all on public.referral_codes, public.referral_attributions from anon, authenticated;
grant all on public.referral_codes, public.referral_attributions to service_role;
grant select on public.referral_codes to authenticated;
create policy referral_codes_own_read on public.referral_codes for select to authenticated
  using (user_id = (select auth.uid()));
-- Referees see their own attribution. Referrers see aggregates through an RPC (S7), never rows.
grant select on public.referral_attributions to authenticated;
create policy referral_attributions_referee_read on public.referral_attributions for select to authenticated
  using (referee_id = (select auth.uid()));

/** Gives a completed candidate their permanent referral code (idempotent). */
create function app.ensure_referral_code(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
begin
  select code into v_code from public.referral_codes where user_id = p_user;
  if found then
    return v_code;
  end if;
  loop
    v_bytes := extensions.gen_random_bytes(7);
    v_code := '';
    for i in 0..6 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    begin
      insert into public.referral_codes (user_id, code) values (p_user, v_code);
      return v_code;
    exception when unique_violation then
      -- Either a code collision (retry) or a concurrent call for the same user (read theirs).
      select code into v_code from public.referral_codes where user_id = p_user;
      if found then
        return v_code;
      end if;
    end;
  end loop;
end $$;

/**
 * Attributes the caller to a referrer. Allowed once, only while onboarding is unfinished and the
 * account is new (no existing-user referrals), never to oneself.
 * Returns {ok:true, referrer_first_name} or {ok:false, error}. User errors are returned, not raised,
 * so the transaction commits and failed attempts still count towards the rate limit.
 */
create function public.apply_referral_code(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_me public.candidate_profiles;
  v_referrer uuid;
  v_max_age int;
  v_name text;
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  if not app.rate_limit('referral_code', v_uid::text, 10, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  select * into v_me from public.candidate_profiles where user_id = v_uid;
  select coalesce((value #>> '{}')::int, 30) into v_max_age
  from public.app_settings where key = 'referral.max_account_age_days';
  if v_me.completed_at is not null or v_me.created_at < now() - make_interval(days => coalesce(v_max_age, 30)) then
    return jsonb_build_object('ok', false, 'error', 'referral_window_closed');
  end if;
  if exists (select 1 from public.referral_attributions where referee_id = v_uid) then
    return jsonb_build_object('ok', false, 'error', 'already_referred');
  end if;
  select rc.user_id into v_referrer
  from public.referral_codes rc
  join public.profiles p on p.user_id = rc.user_id
  where rc.code = v_code and p.account_status = 'active';
  if v_referrer is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_referral_code');
  end if;
  if v_referrer = v_uid then
    return jsonb_build_object('ok', false, 'error', 'self_referral');
  end if;
  insert into public.referral_attributions (referee_id, referrer_id, code) values (v_uid, v_referrer, v_code);
  select split_part(btrim(full_name), ' ', 1) into v_name from public.candidate_profiles where user_id = v_referrer;
  return jsonb_build_object('ok', true, 'referrer_first_name', v_name);
end $$;

/** Finishes onboarding once every required field is present. Idempotent. */
create function public.complete_onboarding() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_missing text[];
  v_code text;
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  v_missing := app.profile_missing_fields(v_uid);
  if cardinality(v_missing) > 0 then
    raise exception 'profile_incomplete' using errcode = 'P0001', detail = array_to_string(v_missing, ',');
  end if;
  update public.candidate_profiles
  set completed_at = coalesce(completed_at, now()), onboarding_step = 'done'
  where user_id = v_uid;
  v_code := app.ensure_referral_code(v_uid);
  return jsonb_build_object('complete', true, 'referral_code', v_code);
end $$;

-- ---------------- CV activation (EMP-007) ----------------
/** Marks an uploaded CV active once its object exists in storage; the previous CV becomes 'replaced'. */
create function public.activate_cv(p_file_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_file public.candidate_files;
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  select * into v_file from public.candidate_files where id = p_file_id and candidate_id = v_uid for update;
  if not found or v_file.status <> 'uploading' then
    raise exception 'file_not_found' using errcode = 'P0001';
  end if;
  if not exists (
    select 1 from storage.objects o where o.bucket_id = 'candidate-files' and o.name = v_file.storage_path
  ) then
    raise exception 'file_not_uploaded' using errcode = 'P0001';
  end if;
  update public.candidate_files set status = 'replaced'
  where candidate_id = v_uid and status = 'active';
  update public.candidate_files set status = 'active' where id = p_file_id;
end $$;

-- A CV that was sent with an application stays available to that employer (D-11): the owner may not
-- delete its storage object. Unreferenced CVs can be deleted as before.
drop policy candidate_files_owner_delete on storage.objects;
create policy candidate_files_owner_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'candidate-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (
      select 1 from public.candidate_files f
      join public.applications a on a.cv_file_id = f.id
      where f.storage_path = name
    )
  );

-- ---------------- product analytics (brief §15) ----------------
/**
 * Records an allow-listed product event. Users are stored only as a salted hash; property keys that
 * could carry personal data are dropped. Callable before sign-in (anon_id) for onboarding_started.
 */
create function public.track_event(p_event text, p_props jsonb default '{}'::jsonb, p_anon_id text default null,
  p_app_version text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_allowed constant text[] := array[
    'onboarding_started', 'otp_verified', 'onboarding_step_completed', 'onboarding_completed', 'profile_updated',
    'job_search_performed', 'job_filter_applied', 'job_viewed', 'job_saved', 'job_unsaved', 'application_started',
    'application_submitted', 'referral_link_shared', 'referral_code_applied', 'cv_uploaded', 'language_changed'
  ];
  v_props jsonb := '{}'::jsonb;
  v_key text;
  v_salt text;
  v_subject text := coalesce(auth.uid()::text, 'anon:' || coalesce(p_anon_id, ''));
begin
  if not (p_event = any (v_allowed)) then
    raise exception 'unknown_event' using errcode = 'check_violation';
  end if;
  if not app.rate_limit('analytics', v_subject, 300, interval '1 hour') then
    return; -- silently drop: analytics must never break the app
  end if;
  if jsonb_typeof(p_props) = 'object' and length(p_props::text) <= 2000 then
    for v_key in select jsonb_object_keys(p_props) loop
      if v_key !~* '(otp|password|token|phone|mobile|email|name|signature|secret|upi|address)' then
        v_props := v_props || jsonb_build_object(v_key, p_props -> v_key);
      end if;
    end loop;
  end if;
  select value #>> '{}' into v_salt from public.app_settings where key = 'analytics.user_salt';
  insert into public.analytics_events (event, anon_id, user_ref, props, app, app_version)
  values (
    p_event,
    case when auth.uid() is null then left(p_anon_id, 64) end,
    case when auth.uid() is not null
      then encode(extensions.digest(coalesce(v_salt, '') || auth.uid()::text, 'sha256'), 'hex') end,
    v_props, 'employee', left(p_app_version, 32)
  );
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.profile_missing_fields(uuid), app.is_profile_complete(uuid),
  app.ensure_referral_code(uuid) from public, anon, authenticated;
grant execute on function app.can_browse_jobs() to anon, authenticated;
revoke execute on function public.my_profile_status(), public.set_preferred_categories(uuid[]),
  public.confirm_age_18_plus(boolean), public.apply_referral_code(text), public.complete_onboarding(),
  public.activate_cv(uuid), public.track_event(text, jsonb, text, text) from public, anon;
grant execute on function public.my_profile_status(), public.set_preferred_categories(uuid[]),
  public.confirm_age_18_plus(boolean), public.apply_referral_code(text), public.complete_onboarding(),
  public.activate_cv(uuid) to authenticated;
grant execute on function public.track_event(text, jsonb, text, text) to anon, authenticated;
grant execute on all functions in schema app to service_role;
