-- Companies, jobs and the job lifecycle (ARCHITECTURE §5.3, D-16, D-18, D-50, D-51).

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 120),
  sector_id uuid not null references public.sectors (id),
  contact_person text not null check (length(btrim(contact_person)) between 1 and 80),
  contact_email text not null check (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone text not null check (contact_phone ~ '^\+91[6-9][0-9]{9}$'),
  address_line text not null check (length(btrim(address_line)) between 1 and 200),
  locality_id uuid not null references public.localities (id),
  pincode text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  website text check (website is null or length(website) <= 200),
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  logo_path text,
  -- "Verified employer" badge only; does not gate publishing (D-35).
  verification_state public.verification_state not null default 'unverified',
  account_status public.account_status not null default 'active',
  status_reason text,
  profile_completed_at timestamptz,
  created_by uuid not null references public.profiles (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index companies_status_idx on public.companies (account_status);
create index companies_name_trgm on public.companies using gin (name extensions.gin_trgm_ops);

-- One owner per company in MVP (D-17); table allows staff seats later without redesign.
create table public.company_members (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  member_role text not null default 'owner' check (member_role = 'owner'),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
create unique index company_members_one_company_per_user on public.company_members (user_id);

create trigger companies_touch before update on public.companies for each row execute function app.touch_updated_at();

create function app.validate_company() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not app.is_launch_locality(new.locality_id) then
    raise exception 'company location must be an active launch-city locality' using errcode = 'check_violation';
  end if;
  -- Company profile is complete once all required fields are present (they are NOT NULL).
  if new.profile_completed_at is null then
    new.profile_completed_at := now();
  end if;
  return new;
end $$;
create trigger companies_validate before insert or update on public.companies
  for each row execute function app.validate_company();

-- Creating a company makes the creator its owner.
create function app.handle_new_company() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.company_members (company_id, user_id) values (new.id, new.created_by);
  return new;
end $$;
create trigger companies_add_owner after insert on public.companies
  for each row execute function app.handle_new_company();

-- Companies the current user belongs to. `p_active_only` excludes suspended companies (D-50).
create function app.my_company_ids(p_active_only boolean default false) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select cm.company_id
  from public.company_members cm
  join public.companies c on c.id = cm.company_id
  where cm.user_id = auth.uid()
    and (not p_active_only or c.account_status = 'active')
$$;
grant execute on function app.my_company_ids(boolean) to authenticated, service_role;

-- ---------------- jobs ----------------
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id),
  title text check (title is null or length(btrim(title)) between 3 and 80),
  sector_id uuid references public.sectors (id),
  category_id uuid references public.job_categories (id),
  description text check (description is null or length(description) <= 4000),
  vacancies int not null default 1 check (vacancies between 1 and 500),
  employment_type_code text,
  salary_disclosed boolean not null default true,
  salary_not_disclosed_ack boolean not null default false,
  salary_min int check (salary_min is null or salary_min between 0 and 1000000),
  salary_max int check (salary_max is null or salary_max between 0 and 1000000),
  salary_period public.salary_period,
  city_id uuid references public.cities (id),
  locality_id uuid references public.localities (id),
  address_text text check (address_text is null or length(address_text) <= 200),
  education_min_code text,
  experience_code text,
  shift_codes text[] not null default '{}',
  shift_timing text check (shift_timing is null or length(shift_timing) <= 80),
  working_hours text check (working_hours is null or length(working_hours) <= 80),
  benefit_codes text[] not null default '{}',
  benefits_other text check (benefits_other is null or length(benefits_other) <= 200),
  skill_codes text[] not null default '{}',
  application_deadline date,
  no_candidate_fees_confirmed boolean not null default false,
  status public.job_status not null default 'draft',
  published_at timestamptz,
  first_published_at timestamptz,
  expires_at timestamptz,
  featured_until timestamptz,
  closed_reason_code text,
  moderation_reason text,
  has_applications boolean not null default false,
  version int not null default 1,
  search_doc tsvector generated always as (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(description, '')), 'C')
  ) stored,
  created_by uuid not null references public.profiles (user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint salary_range check (salary_min is null or salary_max is null or salary_min <= salary_max),
  constraint live_job_has_dates check (
    status not in ('active', 'paused') or (published_at is not null and expires_at is not null)
  ),
  constraint featured_within_listing check (featured_until is null or expires_at is null or featured_until <= expires_at)
);
create index jobs_discovery_idx on public.jobs (status, city_id, expires_at);
create index jobs_published_idx on public.jobs (published_at desc) where status = 'active';
create index jobs_featured_idx on public.jobs (featured_until) where status = 'active' and featured_until is not null;
create index jobs_category_idx on public.jobs (category_id);
create index jobs_sector_idx on public.jobs (sector_id);
create index jobs_locality_idx on public.jobs (locality_id);
create index jobs_salary_idx on public.jobs (salary_min, salary_max);
create index jobs_company_idx on public.jobs (company_id, status);
create index jobs_search_idx on public.jobs using gin (search_doc);
create index jobs_title_trgm on public.jobs using gin (title extensions.gin_trgm_ops);

create table public.job_versions (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  version int not null,
  snapshot jsonb not null,
  changed_by uuid,
  created_at timestamptz not null default now(),
  unique (job_id, version)
);

create table public.job_status_history (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  from_status public.job_status,
  to_status public.job_status not null,
  actor_id uuid,
  actor_kind public.actor_kind not null,
  reason_code text,
  note text,
  created_at timestamptz not null default now()
);
create index job_status_history_job_idx on public.job_status_history (job_id, created_at);

create table public.job_daily_stats (
  job_id uuid not null references public.jobs (id) on delete cascade,
  day date not null,
  views int not null default 0 check (views >= 0),
  apply_starts int not null default 0 check (apply_starts >= 0),
  applications int not null default 0 check (applications >= 0),
  primary key (job_id, day)
);

create table public.saved_jobs (
  candidate_id uuid not null references public.candidate_profiles (user_id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (candidate_id, job_id)
);

create trigger jobs_touch before update on public.jobs for each row execute function app.touch_updated_at();
create trigger job_versions_append_only before update or delete on public.job_versions for each row execute function app.forbid_mutation();
create trigger job_status_history_append_only before update or delete on public.job_status_history for each row execute function app.forbid_mutation();

-- Legal job transitions. Mirrors packages/shared/src/state/job.ts JOB_TRANSITIONS (parity-tested).
create table app.job_transitions (
  from_status public.job_status not null,
  to_status public.job_status not null,
  actor public.actor_kind not null,
  primary key (from_status, to_status, actor)
);
insert into app.job_transitions (from_status, to_status, actor) values
  ('draft', 'payment_pending', 'system'),
  ('payment_pending', 'draft', 'system'),
  ('payment_pending', 'active', 'system'),
  ('draft', 'active', 'system'),
  ('active', 'paused', 'employer'),
  ('paused', 'active', 'employer'),
  ('active', 'closed', 'employer'),
  ('paused', 'closed', 'employer'),
  ('active', 'expired', 'system'),
  ('paused', 'expired', 'system'),
  ('suspended', 'expired', 'system'),
  ('active', 'suspended', 'admin'),
  ('paused', 'suspended', 'admin'),
  ('suspended', 'active', 'admin'),
  ('closed', 'payment_pending', 'system'),
  ('expired', 'payment_pending', 'system'),
  ('closed', 'active', 'system'),
  ('expired', 'active', 'system'),
  ('draft', 'removed', 'admin'),
  ('payment_pending', 'removed', 'admin'),
  ('active', 'removed', 'admin'),
  ('paused', 'removed', 'admin'),
  ('closed', 'removed', 'admin'),
  ('expired', 'removed', 'admin'),
  ('suspended', 'removed', 'admin');

-- Validates vocabulary/location, enforces the lifecycle, and records history for every status change.
-- Status changes happen only inside trusted functions, which set samarth.actor_kind (default 'system').
create function app.enforce_job_rules() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_actor public.actor_kind := coalesce(app.ctx('actor_kind'), 'system')::public.actor_kind;
begin
  if new.locality_id is not null then
    if not app.is_launch_locality(new.locality_id) then
      raise exception 'job location must be an active launch-city locality' using errcode = 'check_violation';
    end if;
    select l.city_id into new.city_id from public.localities l where l.id = new.locality_id;
  end if;
  if new.category_id is not null and new.sector_id is not null and not exists (
    select 1 from public.job_categories jc where jc.id = new.category_id and jc.sector_id = new.sector_id
  ) then
    raise exception 'category does not belong to sector' using errcode = 'check_violation';
  end if;
  if (new.employment_type_code is not null and not app.is_taxonomy_code('employment_type', new.employment_type_code))
     or (new.education_min_code is not null and not app.is_taxonomy_code('education', new.education_min_code))
     or (new.experience_code is not null and not app.is_taxonomy_code('experience_band', new.experience_code))
     or not app.are_taxonomy_codes('shift', new.shift_codes)
     or not app.are_taxonomy_codes('benefit', new.benefit_codes)
     or not app.are_taxonomy_codes('skill', new.skill_codes) then
    raise exception 'unknown taxonomy code on job' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'jobs must be created as draft' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.company_id is distinct from old.company_id then
    raise exception 'job company cannot change' using errcode = 'insufficient_privilege';
  end if;

  if new.status is distinct from old.status then
    if not exists (
      select 1 from app.job_transitions t
      where t.from_status = old.status and t.to_status = new.status and t.actor = v_actor
    ) then
      raise exception 'illegal job transition % -> % by %', old.status, new.status, v_actor
        using errcode = 'check_violation';
    end if;
    if new.status = 'active' and old.status in ('draft', 'payment_pending', 'closed', 'expired') then
      new.first_published_at := coalesce(old.first_published_at, new.published_at);
    end if;
  end if;
  return new;
end $$;
create trigger jobs_enforce before insert or update on public.jobs
  for each row execute function app.enforce_job_rules();

create function app.record_job_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.job_status_history (job_id, from_status, to_status, actor_id, actor_kind, reason_code, note)
  values (
    new.id,
    case when tg_op = 'UPDATE' then old.status end,
    new.status,
    auth.uid(),
    case when tg_op = 'INSERT' then 'employer'::public.actor_kind
         else coalesce(app.ctx('actor_kind'), 'system')::public.actor_kind end,
    app.ctx('reason_code'),
    app.ctx('note')
  );
  return null;
end $$;
create trigger jobs_status_history_ins after insert on public.jobs
  for each row execute function app.record_job_status();
create trigger jobs_status_history_upd after update of status on public.jobs
  for each row when (old.status is distinct from new.status) execute function app.record_job_status();

-- ---------------- candidate-facing job view ----------------
-- Exposes only discoverable jobs (active, unexpired, launch city, company active) and only
-- non-sensitive columns. No employer contact details (PRD §8.1 "contact through platform").
-- Runs with the view owner's rights by design: clients get SELECT on this view, never on jobs.
create view public.public_jobs with (security_barrier = true) as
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
  and ci.is_launch_city;
