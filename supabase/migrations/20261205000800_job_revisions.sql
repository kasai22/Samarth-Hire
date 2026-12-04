-- Enterprise slice D-98: moderation of live job edits (brief §6/§11, approved 2026-12-04).
--
-- Edits to an active or paused job are split by field:
--  * immediate       vacancies, application deadline (D-16 extend-only still applies), fee confirmation
--  * minor_eligible  free text where an edit the employer explicitly confirms as a minor correction
--                    (spelling, punctuation, grammar, formatting, whitespace, line breaks) saves at once,
--                    if a deterministic check agrees; it is recorded as an applied 'minor' revision
--  * material        everything else (meaning of the text, pay, eligibility, conditions, address,
--                    contact details): a pending revision for an admin with jobs.moderate. The approved
--                    version stays live until approval; an address change pauses an active listing.
-- D-16 locks are checked on submission and again on approval. No automated classifier decides a
-- material change: the check only guards the employer's minor-correction declaration.

-- ---------------- review pause: system may pause and resume a listing ----------------
insert into app.job_transitions (from_status, to_status, actor) values
  ('active', 'paused', 'system'),
  ('paused', 'active', 'system')
on conflict do nothing;

-- ---------------- revisions ----------------
create table public.job_revisions (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  classification text not null check (classification in ('minor', 'material')),
  status text not null check (status in (
    'pending', 'clarification_requested', 'approved', 'rejected', 'withdrawn', 'superseded', 'applied')),
  -- {field: {"old": <live value when submitted>, "new": <proposed value>}}
  changes jsonb not null check (jsonb_typeof(changes) = 'object' and changes <> '{}'::jsonb),
  base_version int not null,
  applied_version int,
  minor_confirmed boolean not null default false,
  paused_listing boolean not null default false,
  submitted_by uuid not null references public.profiles (user_id),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (user_id),
  reviewed_at timestamptz,
  review_reason text check (review_reason is null or length(review_reason) <= 1000),
  clarification_note text check (clarification_note is null or length(clarification_note) <= 1000),
  updated_at timestamptz not null default now(),
  constraint job_revisions_minor_applied check ((classification = 'minor') = (status = 'applied'))
);
-- At most one revision awaits review per job.
create unique index job_revisions_one_open on public.job_revisions (job_id)
  where status in ('pending', 'clarification_requested');
create index job_revisions_job_idx on public.job_revisions (job_id, submitted_at desc);
create index job_revisions_queue_idx on public.job_revisions (status, submitted_at);
alter table public.job_revisions enable row level security;
grant all on public.job_revisions to service_role;
-- Read and written through RPCs only (no client grants).

/** Revisions keep what was submitted; only the review outcome moves forward. */
create function app.guard_job_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'job revisions cannot be deleted' using errcode = 'insufficient_privilege';
  end if;
  if (new.job_id, new.company_id, new.classification, new.changes, new.base_version, new.submitted_by,
      new.submitted_at, new.minor_confirmed)
     is distinct from
     (old.job_id, old.company_id, old.classification, old.changes, old.base_version, old.submitted_by,
      old.submitted_at, old.minor_confirmed) then
    raise exception 'a submitted revision cannot change' using errcode = 'insufficient_privilege';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'pending' and new.status in ('clarification_requested', 'approved', 'rejected', 'withdrawn', 'superseded'))
    or (old.status = 'clarification_requested' and new.status in ('approved', 'rejected', 'withdrawn', 'superseded'))) then
    raise exception 'illegal revision transition % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger job_revisions_guard before update or delete on public.job_revisions
  for each row execute function app.guard_job_revision();

-- ---------------- field classes (mirrors packages/shared/src/job-edit.ts) ----------------
create function app.job_edit_field_class(p_field text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_field = any (array['vacancies', 'application_deadline', 'no_candidate_fees_confirmed']) then 'immediate'
    when p_field = any (array['title', 'description', 'responsibilities', 'qualifications', 'shift_timing',
                              'working_hours', 'benefits_other']) then 'minor_eligible'
    when p_field = any (array['sector_id', 'category_id', 'employment_type_code', 'salary_disclosed',
                              'salary_not_disclosed_ack', 'salary_min', 'salary_max', 'salary_period', 'locality_id',
                              'address_text', 'education_min_code', 'experience_code', 'shift_codes', 'benefit_codes',
                              'skill_codes', 'contact_name', 'contact_phone', 'contact_email']) then 'material'
  end
$$;

create function app.job_edit_fields() returns text[]
language sql immutable set search_path = '' as $$
  select array['vacancies', 'application_deadline', 'no_candidate_fees_confirmed',
               'title', 'description', 'responsibilities', 'qualifications', 'shift_timing', 'working_hours',
               'benefits_other', 'sector_id', 'category_id', 'employment_type_code', 'salary_disclosed',
               'salary_not_disclosed_ack', 'salary_min', 'salary_max', 'salary_period', 'locality_id', 'address_text',
               'education_min_code', 'experience_code', 'shift_codes', 'benefit_codes', 'skill_codes',
               'contact_name', 'contact_phone', 'contact_email']
$$;

/** A job field as JSON for comparison (code lists compare as sets). */
create function app.job_field_value(j public.jobs, p_field text) returns jsonb
language sql immutable set search_path = '' as $$
  select case when p_field in ('shift_codes', 'benefit_codes', 'skill_codes')
              then coalesce((select jsonb_agg(x order by x) from jsonb_array_elements_text(to_jsonb(j) -> p_field) x), '[]'::jsonb)
              else coalesce(to_jsonb(j) -> p_field, 'null'::jsonb) end
$$;

-- ---------------- minor-correction check (mirrors isMinorTextEdit) ----------------
create function app.levenshtein(a text, b text) returns int
language plpgsql immutable set search_path = '' as $$
declare
  la int := char_length(coalesce(a, ''));
  lb int := char_length(coalesce(b, ''));
  prev int[];
  cur int[];
  i int;
  j int;
begin
  if la = 0 then return lb; end if;
  if lb = 0 then return la; end if;
  prev := array(select generate_series(0, lb));
  for i in 1..la loop
    cur := array[i];
    for j in 1..lb loop
      cur := cur || least(prev[j + 1] + 1, cur[j] + 1,
                          prev[j] + case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end);
    end loop;
    prev := cur;
  end loop;
  return prev[lb + 1];
end $$;

create function app.is_typo_pair(a text, b text) returns boolean
language sql immutable set search_path = '' as $$
  select app.levenshtein(a, b) <= greatest(1, greatest(char_length(a), char_length(b)) / 3)
$$;

create function app.normalize_edit_text(p text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(lower(coalesce(p, '')), '[!"#$%&''()*+,\-./:;<=>?@\[\\\]^_`{|}~‘’“”–—…।॥]', ' ', 'g'),
    '\s+', ' ', 'g'))
$$;

/**
 * Whether p_new corrects p_old without changing its meaning: case, punctuation, whitespace, line
 * breaks, misspelt words and grammar words only. Numbers, negations and content words must stay.
 */
create function app.is_minor_text_edit(p_old text, p_new text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  a text;
  b text;
  wa text[];
  wb text[];
  pool text[];
  removed text[] := '{}';
  added text[] := '{}';
  content text[];
  used boolean[];
  w text;
  n text;
  k int;
  found boolean;
  lena int;
  fw text[] := array['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'at',
                     'for', 'with', 'by', 'from', 'as', 'it', 'this', 'that', 'its', 'has', 'have', 'had'];
  neg text[] := array['no', 'not', 'never', 'without', 'nor', 'none', 'cannot', 't', 'కాదు', 'లేదు', 'వద్దు',
                      'లేని', 'కాని'];
begin
  if coalesce(p_old, '') = coalesce(p_new, '') then return true; end if;
  a := app.normalize_edit_text(p_old);
  b := app.normalize_edit_text(p_new);
  if a = '' or b = '' then return false; end if;
  if a = b then return true; end if;
  if array_to_string(array(select (regexp_matches(a, '[0-9]+', 'g'))[1]), ',')
     <> array_to_string(array(select (regexp_matches(b, '[0-9]+', 'g'))[1]), ',') then
    return false;
  end if;
  wa := string_to_array(a, ' ');
  wb := string_to_array(b, ' ');
  foreach n in array neg loop
    if (select count(*) from unnest(wa) x where x = n) <> (select count(*) from unnest(wb) x where x = n) then
      return false;
    end if;
  end loop;
  lena := char_length(a);
  if abs(char_length(b) - lena) > greatest(10, lena * 15 / 100) then return false; end if;

  pool := wb;
  foreach w in array wa loop
    k := array_position(pool, w);
    if k is null then removed := removed || w; else pool := pool[:k - 1] || pool[k + 1:]; end if;
  end loop;
  pool := wa;
  foreach w in array wb loop
    k := array_position(pool, w);
    if k is null then added := added || w; else pool := pool[:k - 1] || pool[k + 1:]; end if;
  end loop;
  if greatest(cardinality(removed), cardinality(added)) > greatest(2, cardinality(wa) * 15 / 100) then
    return false;
  end if;

  content := array(select x from unnest(removed) with ordinality u(x, o) where not x = any (fw) order by o);
  used := array_fill(false, array[cardinality(content)]);
  foreach w in array added loop
    continue when w = any (fw);
    found := false;
    for k in 1..cardinality(content) loop
      if not used[k] and app.is_typo_pair(content[k], w) then
        used[k] := true;
        found := true;
        exit;
      end if;
    end loop;
    if not found then return false; end if;
  end loop;
  return not (false = any (used));
end $$;

-- ---------------- applying changes ----------------
/** Sets the given fields of a live job from {field: {new}}, bumps the version and snapshots it. */
create function app.apply_job_changes(p_job uuid, p_changes jsonb, p_by uuid) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs;
  v_new public.jobs;
begin
  select * into v_job from public.jobs where id = p_job for update;
  v_new := jsonb_populate_record(v_job, (select jsonb_object_agg(k, v -> 'new') from jsonb_each(p_changes) e(k, v)));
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
    updated_by = p_by,
    version = version + 1,
    expires_at = least(coalesce(validity_ends_at, expires_at), app.deadline_end(v_new.application_deadline))
  where id = p_job
  returning * into v_new;
  insert into public.job_versions (job_id, version, snapshot, changed_by)
  values (p_job, v_new.version, app.job_json(v_new), p_by);
  return v_new;
end $$;

/** Resumes a listing the review process paused (still subject to expiry). */
create function app.resume_after_review(p_job uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.jobs where id = p_job and status = 'paused' and expires_at > now()) then
    perform app.system_job_status(p_job, 'active', p_reason);
    return true;
  end if;
  return false;
end $$;

/** Employer inbox notice about a revision (the person who submitted it and the job's creator). */
create function app.notify_revision(p_rev public.job_revisions, p_type text, p_params jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  for v_user in select distinct u from unnest(array[p_rev.submitted_by,
                  (select j.created_by from public.jobs j where j.id = p_rev.job_id)]) u where u is not null loop
    perform app.notify_inbox(v_user, p_type, p_params, '/jobs/' || p_rev.job_id,
      p_type || ':' || p_rev.id || ':' || v_user || ':' || extract(epoch from clock_timestamp()));
  end loop;
end $$;

-- ---------------- save_job: live edits go through D-98 ----------------
/**
 * Creates a draft (p_job null; jobs.create) or saves a draft / live job (manage permission).
 * Live jobs: D-16 locks first; immediate fields apply at once; text the employer confirms as a minor
 * correction (p.minor_correction = true) applies at once if the check agrees, else error not_minor;
 * other changes become a pending revision (the live version stays). Returns {ok, job_id, created,
 * review?, revision_id?, paused?} or {ok:false, error: validation|locked|not_minor|not_editable|not_found, fields}.
 */
create or replace function public.save_job(p_job uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_company uuid := app.my_company_id();
  v_old public.jobs;
  v_new public.jobs;
  v_cur public.jobs;
  v_live boolean;
  v_errors jsonb;
  v_locked jsonb := '{}'::jsonb;
  f text;
  v_minor boolean := coalesce(p ->> 'minor_correction', '') = 'true';
  v_a jsonb;
  v_b jsonb;
  v_class text;
  v_now_apply jsonb := '{}'::jsonb;
  v_text jsonb := '{}'::jsonb;
  v_material jsonb := '{}'::jsonb;
  v_not_minor jsonb := '{}'::jsonb;
  v_open public.job_revisions;
  v_rev public.job_revisions;
  v_address boolean;
  v_pause boolean := false;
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

  if not v_live then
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
      updated_by = v_uid
    where id = p_job
    returning * into v_new;
    perform app.write_audit('job.draft_saved', 'jobs', p_job::text, app.job_json(v_old), app.job_json(v_new));
    return jsonb_build_object('ok', true, 'job_id', p_job, 'created', false);
  end if;

  -- D-16: after the first application, locked fields cannot change and the deadline only extends.
  if v_old.has_applications then
    foreach f in array app.job_locked_fields() loop
      if app.job_field_value(v_new, f) is distinct from app.job_field_value(v_old, f) then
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
  -- D-105: an edit never cuts a paid featured period short.
  if v_old.featured_until > now()
     and least(coalesce(v_old.validity_ends_at, v_old.expires_at), app.deadline_end(v_new.application_deadline))
         < v_old.featured_until then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"application_deadline":"featured_active"}'::jsonb);
  end if;

  -- D-98: sort every changed field.
  foreach f in array app.job_edit_fields() loop
    v_a := app.job_field_value(v_old, f);
    v_b := app.job_field_value(v_new, f);
    continue when v_a is not distinct from v_b;
    v_class := app.job_edit_field_class(f);
    if v_class = 'immediate' then
      v_now_apply := v_now_apply || jsonb_build_object(f, jsonb_build_object('old', v_a, 'new', v_b));
    elsif v_class = 'minor_eligible' and v_minor and app.is_minor_text_edit(v_a #>> '{}', v_b #>> '{}') then
      v_text := v_text || jsonb_build_object(f, jsonb_build_object('old', v_a, 'new', v_b));
    else
      v_material := v_material || jsonb_build_object(f, jsonb_build_object('old', v_a, 'new', v_b));
      v_not_minor := v_not_minor || jsonb_build_object(f, 'not_minor');
    end if;
  end loop;
  -- A declared minor correction must be minor throughout; the employer unticks it to ask for review.
  if v_minor and v_material <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'not_minor', 'fields', v_not_minor);
  end if;
  if v_now_apply = '{}'::jsonb and v_text = '{}'::jsonb and v_material = '{}'::jsonb then
    return jsonb_build_object('ok', true, 'job_id', p_job, 'created', false, 'unchanged', true);
  end if;

  -- Immediate fields and confirmed minor corrections go live now, with a version and audit record.
  if v_now_apply <> '{}'::jsonb or v_text <> '{}'::jsonb then
    v_cur := app.apply_job_changes(p_job, v_now_apply || v_text, v_uid);
    update public.jobs set featured_until = least(featured_until, expires_at)
    where id = p_job and featured_until > expires_at;
    perform app.write_audit('job.edited_live', 'jobs', p_job::text, app.job_json(v_old), app.job_json(v_cur));
    if v_text <> '{}'::jsonb then
      insert into public.job_revisions (job_id, company_id, classification, status, changes, base_version,
                                        applied_version, minor_confirmed, submitted_by)
      values (p_job, v_old.company_id, 'minor', 'applied', v_text, v_old.version, v_cur.version, true, v_uid)
      returning * into v_rev;
      perform app.write_audit('job.minor_correction', 'job_revisions', v_rev.id::text,
        (select jsonb_object_agg(k, v -> 'old') from jsonb_each(v_text) e(k, v)),
        (select jsonb_object_agg(k, v -> 'new') from jsonb_each(v_text) e(k, v)) || jsonb_build_object('job_id', p_job));
    end if;
  end if;

  if v_material = '{}'::jsonb then
    return jsonb_build_object('ok', true, 'job_id', p_job, 'created', false, 'review', 'none',
      'minor_revision_id', v_rev.id);
  end if;

  -- Material changes: a pending revision replaces any earlier one; the live version stays.
  select * into v_cur from public.jobs where id = p_job for update;
  select * into v_open from public.job_revisions
  where job_id = p_job and status in ('pending', 'clarification_requested') for update;
  if v_open.id is not null then
    update public.job_revisions set status = 'superseded' where id = v_open.id;
    perform app.write_audit('job.revision_superseded', 'job_revisions', v_open.id::text, null,
      jsonb_build_object('job_id', p_job));
  end if;
  v_address := v_material ?| array['locality_id', 'address_text'];
  if v_address and v_cur.status = 'active' then
    perform app.system_job_status(p_job, 'paused', 'address_review');
    v_pause := true;
  elsif v_address and coalesce(v_open.paused_listing, false) then
    v_pause := true; -- still paused for review
  elsif coalesce(v_open.paused_listing, false) then
    perform app.resume_after_review(p_job, 'address_review_withdrawn');
  end if;
  insert into public.job_revisions (job_id, company_id, classification, status, changes, base_version,
                                    paused_listing, submitted_by)
  values (p_job, v_cur.company_id, 'material', 'pending', v_material, v_cur.version, v_pause, v_uid)
  returning * into v_rev;
  perform app.write_audit('job.revision_submitted', 'job_revisions', v_rev.id::text,
    (select jsonb_object_agg(k, v -> 'old') from jsonb_each(v_material) e(k, v)),
    (select jsonb_object_agg(k, v -> 'new') from jsonb_each(v_material) e(k, v))
      || jsonb_build_object('job_id', p_job, 'paused_listing', v_pause));
  perform app.notify_admins('jobs.moderate', 'admin_job_edit_submitted',
    jsonb_build_object('job_title', v_cur.title), '/job-edits/' || v_rev.id, 'job_edit:' || v_rev.id);
  return jsonb_build_object('ok', true, 'job_id', p_job, 'created', false, 'review', 'pending',
    'revision_id', v_rev.id, 'paused', v_pause);
end $$;

/** Employer lifecycle actions: pause, resume, close (D-18, D-20). D-98: no resume during an address review. */
create or replace function public.job_action(p_job uuid, p_action text, p_reason text default null) returns jsonb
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
  -- D-98: a listing stays paused while an address change awaits review.
  if p_action = 'resume' and exists (
       select 1 from public.job_revisions r where r.job_id = p_job
         and r.status in ('pending', 'clarification_requested') and r.changes ?| array['locality_id', 'address_text']) then
    return jsonb_build_object('ok', false, 'error', 'under_review');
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
  -- A closed job has nothing left to review.
  if v_to = 'closed' then
    update public.job_revisions set status = 'withdrawn'
    where job_id = p_job and status in ('pending', 'clarification_requested');
  end if;
  perform app.write_audit('job.' || p_action, 'jobs', p_job::text,
    jsonb_build_object('status', v_job.status), jsonb_build_object('status', v_to, 'reason', v_reason));
  perform app.track_server('job_' || case p_action when 'pause' then 'paused' when 'resume' then 'resumed' else 'closed' end, auth.uid());
  return jsonb_build_object('ok', true, 'status', v_to);
end $$;

-- ---------------- employer: revisions of a job ----------------
create function app.revision_json(r public.job_revisions) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'job_id', r.job_id, 'classification', r.classification, 'status', r.status,
    'changes', r.changes, 'fields', (select jsonb_agg(k order by k) from jsonb_object_keys(r.changes) k),
    'base_version', r.base_version, 'applied_version', r.applied_version,
    'minor_confirmed', r.minor_confirmed, 'paused_listing', r.paused_listing,
    'submitted_at', r.submitted_at,
    'submitted_by_name', (select ep.full_name from public.employer_profiles ep where ep.user_id = r.submitted_by),
    'reviewed_at', r.reviewed_at, 'review_reason', r.review_reason, 'clarification_note', r.clarification_note)
$$;

/** The open revision (if any) and the edit history of a job the caller can see. */
create function public.employer_job_revisions(p_job uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_job public.jobs;
begin
  perform app.require_employer();
  select * into v_job from public.jobs where id = p_job;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return null;
  end if;
  return jsonb_build_object(
    'open', (select app.revision_json(r) from public.job_revisions r
             where r.job_id = p_job and r.status in ('pending', 'clarification_requested')),
    'history', coalesce((select jsonb_agg(app.revision_json(r) order by r.submitted_at desc)
                         from (select * from public.job_revisions where job_id = p_job
                               order by submitted_at desc limit 30) r), '[]'::jsonb),
    'can_withdraw', app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by));
end $$;

/** Withdraws the job's open revision (manage permission). A review pause ends with it. */
create function public.withdraw_job_revision(p_job uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs;
  v_rev public.job_revisions;
begin
  perform app.require_employer();
  select * into v_job from public.jobs where id = p_job for update;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  update public.job_revisions set status = 'withdrawn'
  where job_id = p_job and status in ('pending', 'clarification_requested')
  returning * into v_rev;
  if v_rev.id is null then
    return jsonb_build_object('ok', false, 'error', 'no_revision');
  end if;
  if v_rev.paused_listing then
    perform app.resume_after_review(p_job, 'address_review_withdrawn');
  end if;
  perform app.write_audit('job.revision_withdrawn', 'job_revisions', v_rev.id::text, null,
    jsonb_build_object('job_id', p_job));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- admin review (jobs.moderate) ----------------
create function public.admin_job_revisions(p_filter text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.has_permission('jobs.moderate') or app.has_permission('jobs.read')) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    select jsonb_agg(x order by (x ->> 'submitted_at') desc) from (
      select app.revision_json(r) || jsonb_build_object(
        'job_title', j.title, 'job_status', j.status, 'company_id', c.id, 'company_name', c.name) x
      from public.job_revisions r
      join public.jobs j on j.id = r.job_id
      join public.companies c on c.id = r.company_id
      where case coalesce(p_filter, 'open')
              when 'open' then r.status in ('pending', 'clarification_requested')
              when 'minor' then r.classification = 'minor'
              when 'decided' then r.status in ('approved', 'rejected', 'withdrawn', 'superseded')
              else false end
      order by r.submitted_at desc
      limit 100) s), '[]'::jsonb);
end $$;

create function public.admin_job_revision(p_revision uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rev public.job_revisions;
  v_job public.jobs;
begin
  if not (app.has_permission('jobs.moderate') or app.has_permission('jobs.read')) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  select * into v_rev from public.job_revisions where id = p_revision;
  if v_rev.id is null then
    return null;
  end if;
  select * into v_job from public.jobs where id = v_rev.job_id;
  return jsonb_build_object(
    'revision', app.revision_json(v_rev)
      || jsonb_build_object('reviewed_by_name', (select au.full_name from public.admin_users au where au.user_id = v_rev.reviewed_by)),
    'job', app.job_json(v_job),
    'company', (select jsonb_build_object('id', c.id, 'name', c.name, 'verification_state', c.verification_state,
                                          'account_status', c.account_status)
                from public.companies c where c.id = v_rev.company_id),
    'locked_fields', case when v_job.has_applications then to_jsonb(app.job_locked_fields()) else '[]'::jsonb end,
    'history', coalesce((select jsonb_agg(app.revision_json(r) order by r.submitted_at desc)
                         from public.job_revisions r where r.job_id = v_rev.job_id and r.id <> v_rev.id), '[]'::jsonb),
    'can_moderate', app.has_permission('jobs.moderate'));
end $$;

/**
 * Approves, rejects or asks the employer to clarify a pending revision (jobs.moderate, reason needed
 * to reject or clarify). Approval re-checks the job is live, that nothing changed underneath, the
 * D-16 locks and the publish rules, then applies the fields and ends any review pause.
 */
create function public.admin_review_job_revision(p_revision uuid, p_decision text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_rev public.job_revisions;
  v_job public.jobs;
  v_merged public.jobs;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_conflict jsonb := '{}'::jsonb;
  v_locked jsonb := '{}'::jsonb;
  v_errors jsonb;
  v_resumed boolean := false;
  k text;
  v jsonb;
begin
  if not app.has_permission('jobs.moderate') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(p_decision, '') not in ('approve', 'reject', 'clarify') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"decision":"invalid"}'::jsonb);
  end if;
  if p_decision in ('reject', 'clarify') and length(coalesce(v_reason, '')) < 5 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"reason":"required"}'::jsonb);
  end if;
  if length(coalesce(v_reason, '')) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"reason":"too_long"}'::jsonb);
  end if;
  select * into v_rev from public.job_revisions where id = p_revision for update;
  if v_rev.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_rev.status not in ('pending', 'clarification_requested') then
    return jsonb_build_object('ok', false, 'error', 'already_decided', 'status', v_rev.status);
  end if;
  select * into v_job from public.jobs where id = v_rev.job_id for update;
  perform set_config('samarth.reason', coalesce(v_reason, ''), true);

  if p_decision = 'approve' then
    if v_job.status not in ('active', 'paused') then
      update public.job_revisions set status = 'superseded', reviewed_by = v_uid, reviewed_at = now(),
        review_reason = 'job_not_live' where id = v_rev.id;
      return jsonb_build_object('ok', false, 'error', 'job_not_live');
    end if;
    for k, v in select * from jsonb_each(v_rev.changes) loop
      if app.job_field_value(v_job, k) is distinct from v -> 'old' then
        v_conflict := v_conflict || jsonb_build_object(k, 'changed');
      end if;
      if v_job.has_applications and k = any (app.job_locked_fields()) then
        v_locked := v_locked || jsonb_build_object(k, 'locked');
      end if;
    end loop;
    if v_locked <> '{}'::jsonb then
      return jsonb_build_object('ok', false, 'error', 'locked', 'fields', v_locked);
    end if;
    if v_conflict <> '{}'::jsonb then
      return jsonb_build_object('ok', false, 'error', 'conflict', 'fields', v_conflict);
    end if;
    v_merged := jsonb_populate_record(v_job,
      (select jsonb_object_agg(e.k, e.v -> 'new') from jsonb_each(v_rev.changes) e(k, v)));
    v_errors := app.job_errors(to_jsonb(v_merged), true);
    if v_errors <> '{}'::jsonb then
      return jsonb_build_object('ok', false, 'error', 'invalid', 'fields', v_errors);
    end if;
    v_job := app.apply_job_changes(v_job.id, v_rev.changes, v_uid);
    update public.job_revisions
    set status = 'approved', reviewed_by = v_uid, reviewed_at = now(), review_reason = v_reason,
        applied_version = v_job.version
    where id = v_rev.id;
    if v_rev.paused_listing then
      v_resumed := app.resume_after_review(v_job.id, 'address_approved');
    end if;
    perform app.write_audit('job.revision_approved', 'job_revisions', v_rev.id::text,
      (select jsonb_object_agg(e.k, e.v -> 'old') from jsonb_each(v_rev.changes) e(k, v)),
      (select jsonb_object_agg(e.k, e.v -> 'new') from jsonb_each(v_rev.changes) e(k, v))
        || jsonb_build_object('job_id', v_job.id, 'version', v_job.version, 'resumed', v_resumed));
    perform app.notify_revision(v_rev, 'job_edit_approved', jsonb_build_object('job_title', v_job.title));
  elsif p_decision = 'reject' then
    update public.job_revisions set status = 'rejected', reviewed_by = v_uid, reviewed_at = now(),
      review_reason = v_reason where id = v_rev.id;
    if v_rev.paused_listing then
      v_resumed := app.resume_after_review(v_job.id, 'address_rejected');
    end if;
    perform app.write_audit('job.revision_rejected', 'job_revisions', v_rev.id::text, null,
      jsonb_build_object('job_id', v_job.id, 'reason', v_reason, 'resumed', v_resumed));
    perform app.notify_revision(v_rev, 'job_edit_rejected',
      jsonb_build_object('job_title', v_job.title, 'reason', v_reason));
  else
    update public.job_revisions set status = 'clarification_requested', reviewed_by = v_uid, reviewed_at = now(),
      clarification_note = v_reason where id = v_rev.id;
    perform app.write_audit('job.revision_clarification', 'job_revisions', v_rev.id::text, null,
      jsonb_build_object('job_id', v_job.id, 'note', v_reason));
    perform app.notify_revision(v_rev, 'job_edit_clarification',
      jsonb_build_object('job_title', v_job.title, 'note', v_reason));
  end if;
  perform set_config('samarth.reason', '', true);
  return jsonb_build_object('ok', true, 'resumed', v_resumed);
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.guard_job_revision(), app.job_edit_field_class(text), app.job_edit_fields(),
  app.job_field_value(public.jobs, text), app.levenshtein(text, text), app.is_typo_pair(text, text),
  app.normalize_edit_text(text), app.is_minor_text_edit(text, text), app.apply_job_changes(uuid, jsonb, uuid),
  app.resume_after_review(uuid, text), app.notify_revision(public.job_revisions, text, jsonb),
  app.revision_json(public.job_revisions)
  from public, anon, authenticated;
revoke execute on function public.employer_job_revisions(uuid), public.withdraw_job_revision(uuid),
  public.admin_job_revisions(text), public.admin_job_revision(uuid), public.admin_review_job_revision(uuid, text, text)
  from public, anon;
grant execute on function public.employer_job_revisions(uuid), public.withdraw_job_revision(uuid),
  public.admin_job_revisions(text), public.admin_job_revision(uuid), public.admin_review_job_revision(uuid, text, text)
  to authenticated;
grant execute on all functions in schema app to service_role;
