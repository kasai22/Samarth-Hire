-- Phase E4: employer job creation and management (Enterprise brief §6, D-16, D-18..D-21, D-87, D-88).
--
-- Job writes move behind audited RPCs (clients lose direct INSERT/UPDATE/DELETE on `jobs`):
--   save_job        create a draft, edit a draft, or edit a live job (D-16 locks after applications,
--                   deadline extend-only, every live edit versioned in job_versions)
--   job_action      pause / resume / close (employer transitions of the state machine)
--   duplicate_job, delete_job_draft, employer_jobs, employer_job
-- Publication itself happens only in the payment / credit paths (E5/E6, D-88).

-- ---------------- new job fields ----------------
alter table public.jobs
  add column responsibilities text check (responsibilities is null or length(responsibilities) <= 2000),
  add column qualifications text check (qualifications is null or length(qualifications) <= 2000),
  -- Job contact for the employer team and admins; never in public_jobs (D-87).
  add column contact_name text check (contact_name is null or length(btrim(contact_name)) between 1 and 80),
  add column contact_phone text check (contact_phone is null or contact_phone ~ '^\+91[6-9][0-9]{9}$'),
  add column contact_email text check (contact_email is null or (length(contact_email) <= 254 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  -- End of the paid validity (published_at + package validity), set when the listing is published;
  -- expires_at = least(validity_ends_at, end of application deadline in IST) (D-19).
  add column validity_ends_at timestamptz,
  add column updated_by uuid references public.profiles (user_id);

-- ---------------- validation (mirrors packages/shared jobPublishableSchema) ----------------
create function app.jtext(p jsonb, k text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(coalesce(p ->> k, '')), '')
$$;

create function app.is_uuid(v text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false)
$$;

create function app.is_active_code(p_kind public.taxonomy_kind, p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.taxonomy_options where kind = p_kind and code = p_code and is_active)
$$;

/** True for a real calendar date written as YYYY-MM-DD. */
create function app.is_iso_date(v text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if v is null or v !~ '^\d{4}-\d{2}-\d{2}$' then
    return false;
  end if;
  return to_char(v::date, 'YYYY-MM-DD') = v;
exception when others then
  return false;
end $$;

/** Text arrays from a jsonb array of strings; null when the key is missing or not an array of strings. */
create function app.jtext_array(p jsonb, k text) returns text[]
language sql immutable set search_path = '' as $$
  select case
    when p -> k is null or jsonb_typeof(p -> k) = 'null' then '{}'::text[]
    when jsonb_typeof(p -> k) <> 'array' then null
    when exists (select 1 from jsonb_array_elements(p -> k) e where jsonb_typeof(e) <> 'string') then null
    else array(select distinct btrim(e) from jsonb_array_elements_text(p -> k) e where btrim(e) <> '' order by 1)
  end
$$;

/** PID BR-06: listings must not ask candidates for money (same patterns as the shared schema). */
create function app.has_prohibited_content(v text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    v ~* '\m(registration|joining|security|training|processing|interview)\s+(fee|fees|charge|charges|deposit)\M'
    or v ~* '\mpay\s+(us|rs\.?|₹|inr)\s*[0-9]'
    or v ~* '\mdeposit\s+(of\s+)?(rs\.?|₹|inr)', false)
$$;

/**
 * Field-level validation of a job payload. `p_full` = everything needed to publish (EMPLOYER-008);
 * otherwise draft rules (each present field must be well-formed). Returns {} or {field: code}.
 */
create function app.job_errors(p jsonb, p_full boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  e jsonb := '{}'::jsonb;
  v text;
  n numeric;
  arr text[];
  v_sector text := app.jtext(p, 'sector_id');
  v_disclosed boolean := coalesce((p ->> 'salary_disclosed')::boolean, true);
  v_min numeric;
  v_max numeric;
begin
  -- title
  v := app.jtext(p, 'title');
  if v is null then
    if p_full then e := e || '{"title":"required"}'; end if;
  elsif length(v) < 3 then e := e || '{"title":"too_short"}';
  elsif length(v) > 80 then e := e || '{"title":"too_long"}';
  elsif app.has_prohibited_content(v) then e := e || '{"title":"prohibited"}';
  end if;
  -- sector / category
  if v_sector is null then
    if p_full then e := e || '{"sector_id":"required"}'; end if;
  elsif not app.is_uuid(v_sector) or not exists (
    select 1 from public.sectors s where s.id = v_sector::uuid and s.is_active) then
    e := e || '{"sector_id":"invalid"}';
  end if;
  v := app.jtext(p, 'category_id');
  if v is null then
    if p_full then e := e || '{"category_id":"required"}'; end if;
  elsif not app.is_uuid(v) or not exists (
    select 1 from public.job_categories c where c.id = v::uuid and c.is_active) then
    e := e || '{"category_id":"invalid"}';
  elsif app.is_uuid(v_sector) and not exists (
    select 1 from public.job_categories c where c.id = v::uuid and c.sector_id = v_sector::uuid) then
    e := e || '{"category_id":"category_sector"}';
  end if;
  -- long texts
  v := app.jtext(p, 'description');
  if v is null then
    if p_full then e := e || '{"description":"required"}'; end if;
  elsif length(v) < 30 then e := e || '{"description":"too_short"}';
  elsif length(v) > 4000 then e := e || '{"description":"too_long"}';
  elsif app.has_prohibited_content(v) then e := e || '{"description":"prohibited"}';
  end if;
  foreach v in array array['responsibilities', 'qualifications'] loop
    if length(app.jtext(p, v)) > 2000 then e := e || jsonb_build_object(v, 'too_long');
    elsif app.has_prohibited_content(app.jtext(p, v)) then e := e || jsonb_build_object(v, 'prohibited');
    end if;
  end loop;
  -- vacancies
  if p ? 'vacancies' and jsonb_typeof(p -> 'vacancies') <> 'null' then
    if jsonb_typeof(p -> 'vacancies') <> 'number' then e := e || '{"vacancies":"invalid"}';
    else
      n := (p ->> 'vacancies')::numeric;
      if n <> trunc(n) or n < 1 or n > 500 then e := e || '{"vacancies":"range"}'; end if;
    end if;
  elsif p_full then e := e || '{"vacancies":"required"}';
  end if;
  -- taxonomy codes
  v := app.jtext(p, 'employment_type_code');
  if v is null then
    if p_full then e := e || '{"employment_type_code":"required"}'; end if;
  elsif not app.is_active_code('employment_type', v) then e := e || '{"employment_type_code":"invalid"}';
  end if;
  v := app.jtext(p, 'education_min_code');
  if v is null then
    if p_full then e := e || '{"education_min_code":"required"}'; end if;
  elsif not app.is_active_code('education', v) then e := e || '{"education_min_code":"invalid"}';
  end if;
  v := app.jtext(p, 'experience_code');
  if v is null then
    if p_full then e := e || '{"experience_code":"required"}'; end if;
  elsif not app.is_active_code('experience_band', v) then e := e || '{"experience_code":"invalid"}';
  end if;
  arr := app.jtext_array(p, 'shift_codes');
  if arr is null or cardinality(arr) > 4
     or exists (select 1 from unnest(arr) c where not app.is_active_code('shift', c)) then
    e := e || '{"shift_codes":"invalid"}';
  elsif p_full and cardinality(arr) = 0 then e := e || '{"shift_codes":"required"}';
  end if;
  arr := app.jtext_array(p, 'benefit_codes');
  if arr is null or cardinality(arr) > 10
     or exists (select 1 from unnest(arr) c where not app.is_active_code('benefit', c)) then
    e := e || '{"benefit_codes":"invalid"}';
  end if;
  arr := app.jtext_array(p, 'skill_codes');
  if arr is null or cardinality(arr) > 20
     or exists (select 1 from unnest(arr) c where not app.is_active_code('skill', c)) then
    e := e || '{"skill_codes":"invalid"}';
  end if;
  -- short texts
  if length(app.jtext(p, 'shift_timing')) > 80 then e := e || '{"shift_timing":"too_long"}'; end if;
  if length(app.jtext(p, 'working_hours')) > 80 then e := e || '{"working_hours":"too_long"}'; end if;
  if length(app.jtext(p, 'address_text')) > 200 then e := e || '{"address_text":"too_long"}'; end if;
  v := app.jtext(p, 'benefits_other');
  if length(v) > 200 then e := e || '{"benefits_other":"too_long"}';
  elsif app.has_prohibited_content(v) then e := e || '{"benefits_other":"prohibited"}';
  end if;
  -- salary (D-21)
  foreach v in array array['salary_min', 'salary_max'] loop
    if p ? v and jsonb_typeof(p -> v) not in ('null', 'number') then
      e := e || jsonb_build_object(v, 'invalid');
    elsif jsonb_typeof(p -> v) = 'number'
          and ((p ->> v)::numeric < 0 or (p ->> v)::numeric > 1000000 or (p ->> v)::numeric <> trunc((p ->> v)::numeric)) then
      e := e || jsonb_build_object(v, 'range');
    end if;
  end loop;
  if not (e ? 'salary_min') and jsonb_typeof(p -> 'salary_min') = 'number' then v_min := (p ->> 'salary_min')::numeric; end if;
  if not (e ? 'salary_max') and jsonb_typeof(p -> 'salary_max') = 'number' then v_max := (p ->> 'salary_max')::numeric; end if;
  if v_min is not null and v_max is not null and v_min > v_max then e := e || '{"salary_max":"salary_range"}'; end if;
  v := app.jtext(p, 'salary_period');
  if v is not null and v not in ('month', 'week', 'day') then e := e || '{"salary_period":"invalid"}'; end if;
  if p_full then
    if v_disclosed then
      if v_min is null and v_max is null and not (e ? 'salary_min') then e := e || '{"salary_min":"salary_required"}'; end if;
      if v is null then e := e || '{"salary_period":"required"}'; end if;
    elsif not coalesce((p ->> 'salary_not_disclosed_ack')::boolean, false) then
      e := e || '{"salary_not_disclosed_ack":"salary_required"}';
    end if;
  end if;
  -- location
  v := app.jtext(p, 'locality_id');
  if v is null then
    if p_full then e := e || '{"locality_id":"required"}'; end if;
  elsif not app.is_uuid(v) or not app.is_launch_locality(v::uuid) then e := e || '{"locality_id":"launch_area"}';
  end if;
  -- deadline (D-19)
  v := app.jtext(p, 'application_deadline');
  if v is null then
    if p_full then e := e || '{"application_deadline":"required"}'; end if;
  elsif not app.is_iso_date(v) then
    e := e || '{"application_deadline":"invalid"}';
  elsif p_full and v::date < (now() at time zone 'Asia/Kolkata')::date then
    e := e || '{"application_deadline":"past"}';
  elsif v::date > (now() at time zone 'Asia/Kolkata')::date + 365 then
    e := e || '{"application_deadline":"range"}';
  end if;
  -- job contact (D-87)
  v := app.jtext(p, 'contact_name');
  if length(v) > 80 then e := e || '{"contact_name":"too_long"}'; end if;
  v := app.jtext(p, 'contact_phone');
  if v is not null and v !~ '^\+91[6-9][0-9]{9}$' then e := e || '{"contact_phone":"invalid"}'; end if;
  v := lower(app.jtext(p, 'contact_email'));
  if v is not null and (v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v) > 254) then
    e := e || '{"contact_email":"invalid"}';
  end if;
  -- no candidate fees (PRD §8.1)
  if p_full and not coalesce((p ->> 'no_candidate_fees_confirmed')::boolean, false) then
    e := e || '{"no_candidate_fees_confirmed":"confirm"}';
  end if;
  return e;
end $$;

/** True when the job has everything needed to publish (used by checkout and credit redemption). */
create function app.job_publish_errors(p_job uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select app.job_errors(to_jsonb(j), true) from public.jobs j where j.id = p_job
$$;

/** End of the deadline day in India (23:59:59.999 IST). */
create function app.deadline_end(p_deadline date) returns timestamptz
language sql immutable set search_path = '' as $$
  select (p_deadline::timestamp + interval '23:59:59.999') at time zone 'Asia/Kolkata'
$$;

create function app.job_json(j public.jobs) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(j) - 'search_doc' - 'moderation_reason' || jsonb_build_object(
    'locality_name', (select l.name_en from public.localities l where l.id = j.locality_id),
    'created_by_name', (select ep.full_name from public.employer_profiles ep where ep.user_id = j.created_by)
  )
$$;

-- Fields locked once a live job has applications (D-16); mirrors JOB_LOCKED_AFTER_APPLICATIONS.
create function app.job_locked_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['title', 'sector_id', 'category_id', 'salary_min', 'salary_max', 'salary_period',
               'salary_disclosed', 'locality_id', 'employment_type_code', 'shift_codes']
$$;

-- ---------------- writes ----------------
/**
 * Creates a draft (p_job null; jobs.create) or saves a draft / live job (manage permission).
 * Returns {ok, job_id, created} or {ok:false, error: validation|locked|not_editable|not_found, fields}.
 */
create function public.save_job(p_job uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_company uuid := app.my_company_id();
  v_old public.jobs;
  v_new public.jobs;
  v_live boolean;
  v_errors jsonb;
  v_locked jsonb := '{}'::jsonb;
  f text;
  v_deadline date;
begin
  p := coalesce(p, '{}'::jsonb);
  if p_job is null then
    if v_company is null or not app.has_company_permission(v_company, 'jobs.create') then
      raise exception 'forbidden' using errcode = 'insufficient_privilege';
    end if;
  else
    select * into v_old from public.jobs where id = p_job for update;
    if v_old.id is null or not app.can_view_job(v_old.company_id, v_old.id, v_old.created_by) then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
    if not app.can_manage_job(v_old.company_id, v_old.id, v_old.created_by) then
      raise exception 'forbidden' using errcode = 'insufficient_privilege';
    end if;
    if v_old.status not in ('draft', 'active', 'paused') then
      return jsonb_build_object('ok', false, 'error', 'not_editable');
    end if;
  end if;

  v_live := coalesce(v_old.status in ('active', 'paused'), false);
  v_errors := app.job_errors(p, v_live);
  if v_errors <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', v_errors);
  end if;

  v_new := jsonb_populate_record(null::public.jobs, jsonb_build_object(
    'title', app.jtext(p, 'title'),
    'sector_id', app.jtext(p, 'sector_id'),
    'category_id', app.jtext(p, 'category_id'),
    'description', app.jtext(p, 'description'),
    'responsibilities', app.jtext(p, 'responsibilities'),
    'qualifications', app.jtext(p, 'qualifications'),
    'vacancies', coalesce(p -> 'vacancies', '1'::jsonb),
    'employment_type_code', app.jtext(p, 'employment_type_code'),
    'salary_disclosed', coalesce((p ->> 'salary_disclosed')::boolean, true),
    'salary_not_disclosed_ack', coalesce((p ->> 'salary_not_disclosed_ack')::boolean, false),
    'salary_min', p -> 'salary_min',
    'salary_max', p -> 'salary_max',
    'salary_period', app.jtext(p, 'salary_period'),
    'locality_id', app.jtext(p, 'locality_id'),
    'address_text', app.jtext(p, 'address_text'),
    'education_min_code', app.jtext(p, 'education_min_code'),
    'experience_code', app.jtext(p, 'experience_code'),
    'shift_codes', to_jsonb(app.jtext_array(p, 'shift_codes')),
    'shift_timing', app.jtext(p, 'shift_timing'),
    'working_hours', app.jtext(p, 'working_hours'),
    'benefit_codes', to_jsonb(app.jtext_array(p, 'benefit_codes')),
    'benefits_other', app.jtext(p, 'benefits_other'),
    'skill_codes', to_jsonb(app.jtext_array(p, 'skill_codes')),
    'application_deadline', app.jtext(p, 'application_deadline'),
    'contact_name', app.jtext(p, 'contact_name'),
    'contact_phone', app.jtext(p, 'contact_phone'),
    'contact_email', lower(app.jtext(p, 'contact_email')),
    'no_candidate_fees_confirmed', coalesce((p ->> 'no_candidate_fees_confirmed')::boolean, false)
  ));
  -- "Not disclosed" clears the range; a disclosed salary clears the acknowledgement.
  if not v_new.salary_disclosed then
    v_new.salary_min := null; v_new.salary_max := null; v_new.salary_period := null;
  else
    v_new.salary_not_disclosed_ack := false;
  end if;

  if p_job is null then
    insert into public.jobs (
      company_id, title, sector_id, category_id, description, responsibilities, qualifications, vacancies,
      employment_type_code, salary_disclosed, salary_not_disclosed_ack, salary_min, salary_max, salary_period,
      locality_id, address_text, education_min_code, experience_code, shift_codes, shift_timing, working_hours,
      benefit_codes, benefits_other, skill_codes, application_deadline, contact_name, contact_phone, contact_email,
      no_candidate_fees_confirmed, created_by, updated_by)
    values (
      v_company, v_new.title, v_new.sector_id, v_new.category_id, v_new.description, v_new.responsibilities,
      v_new.qualifications, v_new.vacancies, v_new.employment_type_code, v_new.salary_disclosed,
      v_new.salary_not_disclosed_ack, v_new.salary_min, v_new.salary_max, v_new.salary_period, v_new.locality_id,
      v_new.address_text, v_new.education_min_code, v_new.experience_code, v_new.shift_codes, v_new.shift_timing,
      v_new.working_hours, v_new.benefit_codes, v_new.benefits_other, v_new.skill_codes, v_new.application_deadline,
      v_new.contact_name, v_new.contact_phone, v_new.contact_email, v_new.no_candidate_fees_confirmed, v_uid, v_uid)
    returning * into v_new;
    perform app.write_audit('job.created', 'jobs', v_new.id::text, null, app.job_json(v_new));
    perform app.track_server('job_draft_created', v_uid);
    return jsonb_build_object('ok', true, 'job_id', v_new.id, 'created', true);
  end if;

  -- D-16: after the first application, locked fields cannot change and the deadline only extends.
  if v_live and v_old.has_applications then
    foreach f in array app.job_locked_fields() loop
      -- Arrays compare as sets (codes are stored sorted by save_job, older rows may not be).
      if (case when f = 'shift_codes' then to_jsonb(array(select unnest(v_new.shift_codes) order by 1))
               else to_jsonb(v_new) -> f end)
         is distinct from
         (case when f = 'shift_codes' then to_jsonb(array(select unnest(v_old.shift_codes) order by 1))
               else to_jsonb(v_old) -> f end) then
        v_locked := v_locked || jsonb_build_object(f, 'locked');
      end if;
    end loop;
    if v_new.application_deadline < v_old.application_deadline then
      v_locked := v_locked || '{"application_deadline":"extend_only"}';
    end if;
    if v_locked <> '{}'::jsonb then
      return jsonb_build_object('ok', false, 'error', 'locked', 'fields', v_locked);
    end if;
  end if;

  update public.jobs set
    title = v_new.title, sector_id = v_new.sector_id, category_id = v_new.category_id,
    description = v_new.description, responsibilities = v_new.responsibilities,
    qualifications = v_new.qualifications, vacancies = v_new.vacancies,
    employment_type_code = v_new.employment_type_code, salary_disclosed = v_new.salary_disclosed,
    salary_not_disclosed_ack = v_new.salary_not_disclosed_ack, salary_min = v_new.salary_min,
    salary_max = v_new.salary_max, salary_period = v_new.salary_period, locality_id = v_new.locality_id,
    address_text = v_new.address_text, education_min_code = v_new.education_min_code,
    experience_code = v_new.experience_code, shift_codes = v_new.shift_codes,
    shift_timing = v_new.shift_timing, working_hours = v_new.working_hours,
    benefit_codes = v_new.benefit_codes, benefits_other = v_new.benefits_other,
    skill_codes = v_new.skill_codes, application_deadline = v_new.application_deadline,
    contact_name = v_new.contact_name, contact_phone = v_new.contact_phone,
    contact_email = v_new.contact_email, no_candidate_fees_confirmed = v_new.no_candidate_fees_confirmed,
    updated_by = v_uid,
    version = case when v_live then version + 1 else version end,
    -- A live listing ends at the earlier of its paid validity and the deadline (D-19).
    expires_at = case when v_live then least(coalesce(validity_ends_at, expires_at),
                                             app.deadline_end(v_new.application_deadline))
                      else expires_at end
  where id = p_job
  returning * into v_new;
  if v_live then
    update public.jobs set featured_until = least(featured_until, expires_at)
    where id = p_job and featured_until > expires_at;
    insert into public.job_versions (job_id, version, snapshot, changed_by)
    values (p_job, v_new.version, app.job_json(v_new), v_uid);
  end if;
  perform app.write_audit(case when v_live then 'job.edited_live' else 'job.draft_saved' end,
    'jobs', p_job::text, app.job_json(v_old), app.job_json(v_new));
  return jsonb_build_object('ok', true, 'job_id', p_job, 'created', false);
end $$;

/** Employer lifecycle actions: pause, resume, close (D-18, D-20). */
create function public.job_action(p_job uuid, p_action text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs;
  v_to public.job_status;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform app.require_employer();
  select * into v_job from public.jobs where id = p_job for update;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  v_to := case p_action
    when 'pause' then case when v_job.status = 'active' then 'paused' end
    when 'resume' then case when v_job.status = 'paused' then 'active' end
    when 'close' then case when v_job.status in ('active', 'paused') then 'closed' end
  end::public.job_status;
  if v_to is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if p_action = 'resume' and (v_job.expires_at is null or v_job.expires_at <= now()) then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;
  if p_action = 'close' and v_reason is not null and v_reason not in ('filled', 'not_needed', 'duplicate', 'other') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"reason":"invalid"}'::jsonb);
  end if;
  perform set_config('samarth.actor_kind', 'employer', true);
  perform set_config('samarth.reason_code', coalesce(v_reason, ''), true);
  update public.jobs
  set status = v_to,
      closed_reason_code = case when v_to = 'closed' then coalesce(v_reason, 'other') else closed_reason_code end,
      updated_by = auth.uid()
  where id = p_job;
  perform set_config('samarth.actor_kind', '', true);
  perform set_config('samarth.reason_code', '', true);
  perform app.write_audit('job.' || p_action, 'jobs', p_job::text,
    jsonb_build_object('status', v_job.status), jsonb_build_object('status', v_to, 'reason', v_reason));
  perform app.track_server('job_' || case p_action when 'pause' then 'paused' when 'resume' then 'resumed' else 'closed' end, auth.uid());
  return jsonb_build_object('ok', true, 'status', v_to);
end $$;

/** Copies a job the caller can see into a new draft (jobs.create). The deadline is not copied. */
create function public.duplicate_job(p_job uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_job public.jobs;
  v_id uuid;
begin
  select * into v_job from public.jobs where id = p_job;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.has_company_permission(v_job.company_id, 'jobs.create') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  insert into public.jobs (
    company_id, title, sector_id, category_id, description, responsibilities, qualifications, vacancies,
    employment_type_code, salary_disclosed, salary_not_disclosed_ack, salary_min, salary_max, salary_period,
    locality_id, address_text, education_min_code, experience_code, shift_codes, shift_timing, working_hours,
    benefit_codes, benefits_other, skill_codes, contact_name, contact_phone, contact_email, created_by, updated_by)
  select company_id, title, sector_id, category_id, description, responsibilities, qualifications, vacancies,
    employment_type_code, salary_disclosed, salary_not_disclosed_ack, salary_min, salary_max, salary_period,
    case when app.is_launch_locality(locality_id) then locality_id end, address_text, education_min_code,
    experience_code, shift_codes, shift_timing, working_hours, benefit_codes, benefits_other, skill_codes,
    contact_name, contact_phone, contact_email, v_uid, v_uid
  from public.jobs where id = p_job
  returning id into v_id;
  perform app.write_audit('job.duplicated', 'jobs', v_id::text, null, jsonb_build_object('source_job_id', p_job));
  return jsonb_build_object('ok', true, 'job_id', v_id);
end $$;

/** Deletes a draft that never had an order. */
create function public.delete_job_draft(p_job uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_job public.jobs;
begin
  perform app.require_employer();
  select * into v_job from public.jobs where id = p_job for update;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if v_job.status <> 'draft' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if exists (select 1 from public.orders o where o.job_id = p_job) then
    return jsonb_build_object('ok', false, 'error', 'has_orders');
  end if;
  delete from public.job_assignments where job_id = p_job;
  -- A draft's own status history goes with it (the audit log keeps the deleted draft).
  perform set_config('samarth.delete_draft', p_job::text, true);
  delete from public.jobs where id = p_job;
  perform set_config('samarth.delete_draft', '', true);
  perform app.write_audit('job.draft_deleted', 'jobs', p_job::text, app.job_json(v_job), null);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- reads ----------------
/**
 * The caller's job list (only jobs they may see). Filters: status (text[]), q (title), mine
 * (created by or assigned to me). Returns {total, counts, items}.
 */
create function public.employer_jobs(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_company uuid := app.my_company_id();
  v_status text[] := app.jtext_array(coalesce(p, '{}'::jsonb), 'status');
  v_q text := app.jtext(coalesce(p, '{}'::jsonb), 'q');
  v_mine boolean := coalesce((p ->> 'mine')::boolean, false);
  v_limit int := greatest(1, least(coalesce((p ->> 'limit')::int, 25), 100));
  v_offset int := greatest(0, coalesce((p ->> 'offset')::int, 0));
begin
  perform app.require_employer();
  if v_company is null then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return (
    with visible as (
      select j.* from public.jobs j
      where j.company_id = v_company and app.can_view_job(j.company_id, j.id, j.created_by)
        and (not v_mine or app.is_job_assignee(j.id, j.created_by))
        and (v_q is null or j.title ilike '%' || replace(replace(v_q, '%', '\%'), '_', '\_') || '%')
    ),
    filtered as (
      select * from visible where cardinality(coalesce(v_status, '{}')) = 0 or status::text = any (v_status)
    )
    select jsonb_build_object(
      'total', (select count(*) from filtered),
      'counts', coalesce((select jsonb_object_agg(s, c) from (select status::text s, count(*) c from visible group by 1) x), '{}'::jsonb),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', f.id, 'title', f.title, 'status', f.status, 'locality_name', l.name_en,
          'published_at', f.published_at, 'expires_at', f.expires_at, 'featured_until', f.featured_until,
          'application_deadline', f.application_deadline, 'updated_at', f.updated_at,
          'created_by_name', ep.full_name,
          'applications', (select count(*) from public.applications a where a.job_id = f.id),
          'new_applications', (select count(*) from public.applications a where a.job_id = f.id and a.status = 'applied'),
          'views', coalesce((select sum(s.views) from public.job_daily_stats s where s.job_id = f.id), 0),
          'assignees', (select count(*) from public.job_assignments ja where ja.job_id = f.id))
          order by f.updated_at desc, f.id)
        from (select * from filtered order by updated_at desc, id limit v_limit offset v_offset) f
        left join public.localities l on l.id = f.locality_id
        left join public.employer_profiles ep on ep.user_id = f.created_by), '[]'::jsonb)
    )
  );
end $$;

/** One job with history, assignees, stats, permissions and publish readiness. */
create function public.employer_job(p_job uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_job public.jobs;
  v_manage boolean;
begin
  perform app.require_employer();
  select * into v_job from public.jobs where id = p_job;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return null;
  end if;
  v_manage := app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by);
  return jsonb_build_object(
    'job', app.job_json(v_job),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('from', h.from_status, 'to', h.to_status, 'actor_kind', h.actor_kind,
        'actor', (select ep.full_name from public.employer_profiles ep where ep.user_id = h.actor_id),
        'reason', h.reason_code, 'at', h.created_at) order by h.created_at desc, h.id)
      from public.job_status_history h where h.job_id = p_job), '[]'::jsonb),
    'versions', (select count(*) from public.job_versions v where v.job_id = p_job),
    'assignees', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', ja.user_id, 'full_name', ep.full_name, 'role', cm.member_role)
        order by ep.full_name)
      from public.job_assignments ja
      join public.employer_profiles ep on ep.user_id = ja.user_id
      left join public.company_members cm on cm.user_id = ja.user_id and cm.company_id = v_job.company_id
      where ja.job_id = p_job), '[]'::jsonb),
    'assignable', case when v_manage then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', cm.user_id, 'full_name', ep.full_name, 'role', cm.member_role)
        order by ep.full_name)
      from public.company_members cm join public.employer_profiles ep on ep.user_id = cm.user_id
      where cm.company_id = v_job.company_id and cm.status = 'active'
        and cm.member_role in ('recruiter', 'hiring_manager')), '[]'::jsonb) else '[]'::jsonb end,
    'stats', jsonb_build_object(
      'applications', (select count(*) from public.applications a where a.job_id = p_job),
      'new_applications', (select count(*) from public.applications a where a.job_id = p_job and a.status = 'applied'),
      'views', coalesce((select sum(s.views) from public.job_daily_stats s where s.job_id = p_job), 0)),
    'can', jsonb_build_object(
      'manage', v_manage,
      'publish', app.has_company_permission(v_job.company_id, 'jobs.publish'),
      'create', app.has_company_permission(v_job.company_id, 'jobs.create'),
      'view_applicants', app.can_view_job_applications(v_job.company_id, v_job.id)),
    'publish_errors', app.job_errors(to_jsonb(v_job), true),
    'locked_fields', case when v_job.has_applications and v_job.status in ('active', 'paused')
                          then to_jsonb(app.job_locked_fields()) else '[]'::jsonb end
  );
end $$;

-- Status history stays append-only, except the rows of a draft being deleted by delete_job_draft.
create function app.guard_job_status_history() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and app.ctx('delete_draft') = old.job_id::text then
    return old;
  end if;
  raise exception 'public.job_status_history is append-only' using errcode = 'insufficient_privilege';
end $$;
drop trigger job_status_history_append_only on public.job_status_history;
create trigger job_status_history_append_only before update or delete on public.job_status_history
  for each row execute function app.guard_job_status_history();

-- ---------------- RLS: job writes are RPC-only ----------------
drop policy jobs_member_insert_draft on public.jobs;
drop policy jobs_member_update_draft on public.jobs;
drop policy jobs_member_delete_draft on public.jobs;
revoke insert, update, delete on public.jobs from authenticated;

-- ---------------- privileges ----------------
revoke execute on function app.is_iso_date(text), app.guard_job_status_history() from public, anon, authenticated;
revoke execute on function app.jtext(jsonb, text), app.is_uuid(text), app.is_active_code(public.taxonomy_kind, text),
  app.jtext_array(jsonb, text), app.has_prohibited_content(text), app.job_errors(jsonb, boolean),
  app.job_publish_errors(uuid), app.deadline_end(date), app.job_json(public.jobs), app.job_locked_fields()
  from public, anon, authenticated;
revoke execute on function public.save_job(uuid, jsonb), public.job_action(uuid, text, text),
  public.duplicate_job(uuid), public.delete_job_draft(uuid), public.employer_jobs(jsonb), public.employer_job(uuid)
  from public, anon;
grant execute on function public.save_job(uuid, jsonb), public.job_action(uuid, text, text),
  public.duplicate_job(uuid), public.delete_job_draft(uuid), public.employer_jobs(jsonb), public.employer_job(uuid)
  to authenticated;
grant execute on all functions in schema app to service_role;
