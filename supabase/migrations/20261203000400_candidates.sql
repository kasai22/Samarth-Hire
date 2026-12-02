-- Candidate profile and files (PRD §7.1). Gender, date of birth and photo are not collected (D-08, D-10).

create table public.candidate_profiles (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  full_name text check (full_name is null or (length(btrim(full_name)) between 1 and 80)),
  -- Copied from the verified auth phone; never client-editable.
  mobile_e164 text not null unique check (mobile_e164 ~ '^\+91[6-9][0-9]{9}$'),
  locality_id uuid references public.localities (id),
  education_code text,
  experience_code text,
  experience_years numeric(4, 1) check (experience_years is null or experience_years between 0 and 60),
  availability_code text,
  available_from date,
  skill_codes text[] not null default '{}' check (cardinality(skill_codes) <= 30),
  skills_other text[] not null default '{}' check (cardinality(skills_other) <= 10),
  expected_salary_min int check (expected_salary_min is null or expected_salary_min between 0 and 1000000),
  expected_salary_max int check (expected_salary_max is null or expected_salary_max between 0 and 1000000),
  salary_period public.salary_period,
  salary_undisclosed boolean not null default false,
  shift_codes text[] not null default '{}' check (cardinality(shift_codes) <= 5),
  sharing_notice_version text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expected_salary_range check (
    expected_salary_min is null or expected_salary_max is null or expected_salary_min <= expected_salary_max
  )
);
create index candidate_profiles_locality_idx on public.candidate_profiles (locality_id);

create table public.candidate_preferred_categories (
  candidate_id uuid not null references public.candidate_profiles (user_id) on delete cascade,
  category_id uuid not null references public.job_categories (id),
  created_at timestamptz not null default now(),
  primary key (candidate_id, category_id)
);

-- Immutable file objects: replace = new row; referenced CVs stay for submitted applications (D-11).
create table public.candidate_files (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidate_profiles (user_id) on delete cascade,
  kind text not null default 'cv' check (kind = 'cv'),
  storage_path text not null unique,
  original_name text not null check (length(original_name) between 1 and 200),
  mime text not null check (mime in (
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )),
  size_bytes int not null check (size_bytes > 0 and size_bytes <= 10485760),
  status public.file_status not null default 'uploading',
  scan_status public.scan_status not null default 'not_scanned',
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Path must sit in the owner's folder: {candidate_id}/{file id}.{ext}
  constraint storage_path_in_owner_folder check (storage_path like candidate_id::text || '/%')
);
create unique index candidate_files_one_active_cv on public.candidate_files (candidate_id) where status = 'active';

create trigger candidate_profiles_touch before update on public.candidate_profiles
  for each row execute function app.touch_updated_at();

-- Validate controlled vocabulary + launch-city locality, and protect system columns.
create function app.validate_candidate_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.mobile_e164 is distinct from old.mobile_e164
     and coalesce(app.ctx('allow_mobile_sync'), 'off') <> 'on' then
    raise exception 'mobile number changes require OTP verification' using errcode = 'insufficient_privilege';
  end if;
  if new.locality_id is not null and not app.is_launch_locality(new.locality_id) then
    raise exception 'locality must be an active launch-city locality' using errcode = 'check_violation';
  end if;
  if new.education_code is not null and not app.is_taxonomy_code('education', new.education_code) then
    raise exception 'unknown education code' using errcode = 'check_violation';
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
  return new;
end $$;
create trigger candidate_profiles_validate before insert or update on public.candidate_profiles
  for each row execute function app.validate_candidate_profile();

-- ---------------- new auth user → profile (role derived server-side) ----------------
-- Role rules: app_metadata.role = 'admin' (settable only with the service role, via invite) → admin;
-- phone-only identity → candidate; email identity → employer. Client-controlled user metadata is ignored.
create function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.user_role;
  v_admin_role public.admin_role := 'analyst';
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
    if (new.raw_app_meta_data ->> 'admin_role') in ('super_admin', 'operations', 'finance', 'analyst') then
      v_admin_role := (new.raw_app_meta_data ->> 'admin_role')::public.admin_role;
    end if;
    insert into public.admin_users (user_id, admin_role, invited_by)
    values (new.id, v_admin_role, nullif(new.raw_app_meta_data ->> 'invited_by', '')::uuid);
  end if;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- Verified phone change (Supabase re-verifies via OTP) → keep the candidate's mobile in sync.
create function app.handle_user_phone_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.phone, '') <> '' and new.phone is distinct from old.phone then
    perform set_config('samarth.allow_mobile_sync', 'on', true);
    update public.candidate_profiles set mobile_e164 = '+' || ltrim(new.phone, '+') where user_id = new.id;
    perform set_config('samarth.allow_mobile_sync', 'off', true);
  end if;
  return new;
end $$;
create trigger on_auth_user_phone_changed after update of phone on auth.users
  for each row execute function app.handle_user_phone_change();
