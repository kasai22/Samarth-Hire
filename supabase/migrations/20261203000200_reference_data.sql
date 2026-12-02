-- Configurable marketplace reference data (admin-managed; PRD §2.2 "configurable marketplace").

create table public.cities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name_en text not null,
  name_te text,
  state text not null,
  is_active boolean not null default false,
  -- Only launch cities accept jobs, companies and candidate locations (BRL-01, D-51).
  is_launch_city boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.localities (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.cities (id),
  name_en text not null,
  name_te text,
  pincode text check (pincode ~ '^[1-9][0-9]{5}$'),
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (city_id, name_en)
);
create index localities_city_idx on public.localities (city_id, is_active, sort_order);

create table public.sectors (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  label_en text not null,
  label_te text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.job_categories (
  id uuid primary key default gen_random_uuid(),
  sector_id uuid not null references public.sectors (id),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  label_en text not null,
  label_te text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index job_categories_sector_idx on public.job_categories (sector_id, is_active, sort_order);

-- Business vocabulary (education levels, experience bands, shifts, report reasons…).
-- Deactivated options stay valid on historic records.
create table public.taxonomy_options (
  id uuid primary key default gen_random_uuid(),
  kind public.taxonomy_kind not null,
  code text not null check (code ~ '^[a-z0-9_]+$'),
  label_en text not null,
  label_te text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, code)
);

create table public.packages (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]+$'),
  kind public.package_kind not null,
  name_en text not null,
  name_te text,
  description_en text,
  description_te text,
  price_paise bigint not null check (price_paise >= 0),
  currency char(3) not null default 'INR',
  tax_mode public.tax_mode not null default 'exclusive',
  tax_rate_bps int not null default 1800 check (tax_rate_bps between 0 and 10000),
  validity_days int check (validity_days > 0),
  featured_days int check (featured_days > 0),
  credits int check (credits > 0),
  credit_validity_days int check (credit_validity_days > 0),
  is_active boolean not null default false,
  is_purchasable boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- BRL-10 / EMPLOYER-017: the candidate database can never be sold in the MVP.
  constraint candidate_database_never_purchasable check (kind <> 'candidate_database' or is_purchasable = false),
  constraint single_post_has_validity check (kind <> 'single_post' or validity_days is not null),
  constraint featured_has_days check (kind <> 'featured_addon' or featured_days is not null),
  constraint bundle_has_credits check (kind <> 'bundle' or (credits is not null and credit_validity_days is not null and validity_days is not null))
);

-- Operational settings (CV limits, rate limits, policy URLs, support contacts…). Audited.
create table public.app_settings (
  key text primary key check (key ~ '^[a-z0-9_.]+$'),
  value jsonb not null,
  is_public boolean not null default false,
  description text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

-- Admin role → permission matrix. Mirrors packages/shared/src/permissions.ts (parity-tested).
create table public.admin_role_permissions (
  admin_role public.admin_role not null,
  permission text not null,
  primary key (admin_role, permission)
);

insert into public.admin_role_permissions (admin_role, permission)
select 'super_admin'::public.admin_role, p from unnest(array[
  'dashboard.view','analytics.view','candidates.read','candidates.manage','employers.read','employers.manage',
  'jobs.read','jobs.moderate','applications.read','applications.intervene','reports.manage','payments.read',
  'payments.refund','packages.manage','taxonomy.manage','content.manage','exports.aggregate',
  'exports.personal_data','admins.manage','audit.read','data_requests.manage'
]) p
union all
select 'operations'::public.admin_role, p from unnest(array[
  'dashboard.view','analytics.view','candidates.read','candidates.manage','employers.read','employers.manage',
  'jobs.read','jobs.moderate','applications.read','applications.intervene','reports.manage','payments.read',
  'taxonomy.manage','content.manage','exports.aggregate','exports.personal_data','audit.read','data_requests.manage'
]) p
union all
select 'finance'::public.admin_role, p from unnest(array[
  'dashboard.view','analytics.view','employers.read','jobs.read','payments.read','payments.refund',
  'packages.manage','exports.aggregate','audit.read'
]) p
union all
select 'analyst'::public.admin_role, p from unnest(array['dashboard.view','analytics.view','exports.aggregate']) p;

create trigger cities_touch before update on public.cities for each row execute function app.touch_updated_at();
create trigger localities_touch before update on public.localities for each row execute function app.touch_updated_at();
create trigger sectors_touch before update on public.sectors for each row execute function app.touch_updated_at();
create trigger job_categories_touch before update on public.job_categories for each row execute function app.touch_updated_at();
create trigger taxonomy_options_touch before update on public.taxonomy_options for each row execute function app.touch_updated_at();
create trigger packages_touch before update on public.packages for each row execute function app.touch_updated_at();
create trigger app_settings_touch before update on public.app_settings for each row execute function app.touch_updated_at();

-- A locality is valid for marketplace use only if it and its city are active launch locations.
create function app.is_launch_locality(p_locality uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.localities l join public.cities c on c.id = l.city_id
    where l.id = p_locality and l.is_active and c.is_active and c.is_launch_city
  )
$$;

-- Validates a taxonomy code of a given kind exists (active or historic).
create function app.is_taxonomy_code(p_kind public.taxonomy_kind, p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.taxonomy_options where kind = p_kind and code = p_code)
$$;

create function app.are_taxonomy_codes(p_kind public.taxonomy_kind, p_codes text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(app.is_taxonomy_code(p_kind, c)), true) from unnest(p_codes) c
$$;
