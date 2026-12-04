-- Enterprise E6: employer applicant tracking (brief §9; D-11, D-14, D-50, D-85, D-95, D-110).
--
-- Employers see an application only when the candidate applied to one of their company's jobs and
-- the caller's role covers that job (app.can_view_job_applications: applications.view_all, or
-- applications.view_assigned on a job they created or are assigned to; active companies only).
-- They read the profile snapshot frozen at submission (the candidate's sharing consent), never
-- the live candidate tables. Every write below is an RPC that re-checks the company permission,
-- enforces the state machine through the existing applications triggers and writes the audit log.

insert into public.app_settings (key, value, is_public, description) values
  ('applications.correction_window_days', '7', false,
   'Days after the last status change in which an Owner or HR Admin may correct an application status'),
  ('applications.cv_daily_limit', '200', false,
   'Most CV downloads one employer login may make per day (no bulk export, brief §9)'),
  ('applications.notes_daily_limit', '300', false, 'Most internal notes one employer login may add per day')
on conflict (key) do nothing;

-- ---------------- internal notes (append-only) ----------------
create table public.application_notes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  company_id uuid not null references public.companies (id),
  author_id uuid not null,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index application_notes_app_idx on public.application_notes (application_id, created_at desc);
create trigger application_notes_append_only before update or delete on public.application_notes
  for each row execute function app.forbid_mutation();

-- ---------------- interviews (D-85) ----------------
create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  company_id uuid not null references public.companies (id),
  kind text not null check (kind in ('in_person', 'phone', 'video')),
  starts_at timestamptz not null,
  duration_minutes int not null default 30 check (duration_minutes between 10 and 480),
  -- Shown to the candidate: address (in person), or how they will be reached (phone, video link).
  location text check (location is null or length(location) between 1 and 200),
  instructions text check (instructions is null or length(instructions) between 1 and 500),
  -- Internal only: never mirrored to the candidate.
  notes text check (notes is null or length(notes) between 1 and 1000),
  status text not null default 'scheduled' check (status in ('scheduled', 'rescheduled', 'cancelled', 'completed')),
  cancel_reason text check (cancel_reason is null or length(cancel_reason) between 1 and 500),
  reschedule_count int not null default 0 check (reschedule_count >= 0),
  created_by uuid not null,
  updated_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint interviews_in_person_location check (kind <> 'in_person' or location is not null),
  constraint interviews_cancel_reason check ((status = 'cancelled') = (cancel_reason is not null))
);
-- One upcoming interview per application at a time; a new round is scheduled once it has passed.
create unique index interviews_one_active on public.interviews (application_id)
  where status in ('scheduled', 'rescheduled');
create index interviews_company_time_idx on public.interviews (company_id, starts_at);

-- ---------------- RLS: read through the applicant scope only; writes only via RPCs ----------------
alter table public.application_notes enable row level security;
alter table public.interviews enable row level security;
grant all on public.application_notes, public.interviews to service_role;
grant select on public.application_notes, public.interviews to authenticated;
-- Never visible to candidates or to other companies (no candidate policy exists).
create policy application_notes_member_read on public.application_notes for select to authenticated
  using (exists (select 1 from public.applications a
                 where a.id = application_id and app.can_view_job_applications(a.company_id, a.job_id)));
create policy interviews_member_read on public.interviews for select to authenticated
  using (exists (select 1 from public.applications a
                 where a.id = application_id and app.can_view_job_applications(a.company_id, a.job_id)));

-- ---------------- helpers ----------------
/** {en, te} label of a locality, or null. */
create function app.locality_label(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('en', l.name_en, 'te', l.name_te)
  from public.localities l where app.is_uuid(p_id) and l.id = p_id::uuid
$$;

/** The application locked for update when the caller may see it (company active, role scope). */
create function app.lock_visible_application(p_id uuid) returns public.applications
language plpgsql security definer set search_path = '' as $$
declare v public.applications;
begin
  perform app.require_employer();
  select * into v from public.applications where id = p_id for update;
  if v.id is null or not app.can_view_job_applications(v.company_id, v.job_id) then
    return null;
  end if;
  return v;
end $$;

/** Runs the applications trigger as an employer change (history actor, correction flag, note). */
create function app.set_application_ctx(p_correction boolean, p_note text, p_interview boolean) returns void
language sql security definer set search_path = '' as $$
  select set_config('samarth.actor_kind', 'employer', true),
         set_config('samarth.is_correction', case when p_correction then 'on' else 'off' end, true),
         set_config('samarth.note', coalesce(p_note, ''), true),
         set_config('samarth.status_change', case when p_interview then 'on' else 'off' end, true);
$$;

create function app.clear_application_ctx() returns void
language sql security definer set search_path = '' as $$
  select set_config('samarth.actor_kind', '', true), set_config('samarth.is_correction', 'off', true),
         set_config('samarth.note', '', true), set_config('samarth.status_change', 'off', true);
$$;

/** Validates interview input. Returns {fields} errors, empty when valid. */
create function app.interview_errors(p jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  v_fields jsonb := '{}'::jsonb;
  v_kind text := app.jtext(p, 'kind');
  v_start timestamptz;
  v_dur text := app.jtext(p, 'duration_minutes');
begin
  if v_kind is null then v_fields := v_fields || '{"kind":"required"}';
  elsif v_kind not in ('in_person', 'phone', 'video') then v_fields := v_fields || '{"kind":"invalid"}';
  end if;
  begin
    v_start := (app.jtext(p, 'starts_at'))::timestamptz;
  exception when others then
    v_fields := v_fields || '{"starts_at":"invalid"}';
  end;
  if app.jtext(p, 'starts_at') is null then
    v_fields := v_fields || '{"starts_at":"required"}';
  elsif v_start is not null and v_start <= now() then
    v_fields := v_fields || '{"starts_at":"past"}';
  elsif v_start is not null and v_start > now() + interval '180 days' then
    v_fields := v_fields || '{"starts_at":"range"}';
  end if;
  if v_dur is not null and (case when v_dur ~ '^[0-9]{1,3}$' then v_dur::int not between 10 and 480 else true end) then
    v_fields := v_fields || '{"duration_minutes":"range"}';
  end if;
  if v_kind = 'in_person' and app.jtext(p, 'location') is null then
    v_fields := v_fields || '{"location":"required"}';
  end if;
  if length(app.jtext(p, 'location')) > 200 then v_fields := v_fields || '{"location":"too_long"}'; end if;
  if length(app.jtext(p, 'instructions')) > 500 then v_fields := v_fields || '{"instructions":"too_long"}'; end if;
  if length(app.jtext(p, 'notes')) > 1000 then v_fields := v_fields || '{"notes":"too_long"}'; end if;
  return v_fields;
end $$;

/** Copies an interview's candidate-facing details onto the application (the employee app reads them). */
create function app.mirror_interview(p_app uuid, p_iv public.interviews) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.set_application_ctx(false, null, true);
  update public.applications
  set status = 'interview_scheduled', interview_at = p_iv.starts_at,
      interview_location = p_iv.location, interview_note = p_iv.instructions
  where id = p_app;
  perform app.clear_application_ctx();
end $$;

create function app.interview_json(i public.interviews) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'application_id', i.application_id, 'kind', i.kind, 'starts_at', i.starts_at,
    'duration_minutes', i.duration_minutes, 'location', i.location, 'instructions', i.instructions,
    'notes', i.notes, 'status', i.status, 'cancel_reason', i.cancel_reason,
    'reschedule_count', i.reschedule_count, 'updated_at', i.updated_at,
    'created_by', (select ep.full_name from public.employer_profiles ep where ep.user_id = i.created_by))
$$;

/** Closes interviews when the application leaves the interview stage (past -> completed, future -> cancelled). */
create function app.close_interviews(p_app uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.interviews
  set status = case when starts_at <= now() then 'completed' else 'cancelled' end,
      cancel_reason = case when starts_at <= now() then null else 'application_status_changed' end,
      updated_by = coalesce(auth.uid(), updated_by), updated_at = now()
  where application_id = p_app and status in ('scheduled', 'rescheduled');
end $$;

-- ---------------- reads ----------------
/**
 * Applicants the caller may see (brief §9 dashboard). Filters (all optional): job_id, status[],
 * education, experience, skill (codes from the snapshot), from/to (applied date, India time), q
 * (candidate name), limit (≤100), offset. Returns {total, counts by status, items, jobs}.
 */
create function public.employer_applicants(p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_company uuid := app.my_company_id();
  v_p jsonb := coalesce(p, '{}'::jsonb);
  v_job uuid;
  v_status text[] := app.jtext_array(v_p, 'status');
  v_edu text := app.jtext(v_p, 'education');
  v_exp text := app.jtext(v_p, 'experience');
  v_skill text := app.jtext(v_p, 'skill');
  v_q text := app.jtext(v_p, 'q');
  v_from date;
  v_to date;
  v_limit int := greatest(1, least(coalesce((v_p ->> 'limit')::int, 25), 100));
  v_offset int := greatest(0, coalesce((v_p ->> 'offset')::int, 0));
begin
  perform app.require_employer();
  if v_company is null then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  begin
    v_job := app.jtext(v_p, 'job_id')::uuid;
    v_from := app.jtext(v_p, 'from')::date;
    v_to := app.jtext(v_p, 'to')::date;
  exception when others then
    raise exception 'invalid_filter' using errcode = '22023';
  end;
  if v_q is not null then
    v_q := '%' || replace(replace(replace(left(v_q, 100), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  return (
    with visible as (
      select a.*, j.title as job_title
      from public.applications a join public.jobs j on j.id = a.job_id
      where a.company_id = v_company and app.can_view_job_applications(a.company_id, a.job_id)
    ),
    matched as (
      select * from visible v
      where (v_job is null or v.job_id = v_job)
        and (v_edu is null or v.profile_snapshot ->> 'education_code' = v_edu)
        and (v_exp is null or v.profile_snapshot ->> 'experience_code' = v_exp)
        and (v_skill is null or (jsonb_typeof(v.profile_snapshot -> 'skill_codes') = 'array'
                                 and v.profile_snapshot -> 'skill_codes' ? v_skill))
        and (v_q is null or (v.profile_snapshot ->> 'full_name') ilike v_q)
        and (v_from is null or (v.applied_at at time zone 'Asia/Kolkata')::date >= v_from)
        and (v_to is null or (v.applied_at at time zone 'Asia/Kolkata')::date <= v_to)
    ),
    filtered as (
      select * from matched where cardinality(coalesce(v_status, '{}')) = 0 or status::text = any (v_status)
    )
    select jsonb_build_object(
      'total', (select count(*) from filtered),
      'counts', coalesce((select jsonb_object_agg(s, c) from (select status::text s, count(*) c from matched group by 1) x), '{}'::jsonb),
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', f.id, 'job_id', f.job_id, 'job_title', f.job_title, 'status', f.status,
          'applied_at', f.applied_at, 'status_changed_at', f.status_changed_at,
          'viewed', f.employer_viewed_at is not null,
          'full_name', f.profile_snapshot ->> 'full_name',
          'locality', app.locality_label(f.profile_snapshot ->> 'locality_id'),
          'education_code', f.profile_snapshot ->> 'education_code',
          'experience_code', f.profile_snapshot ->> 'experience_code',
          'experience_years', f.profile_snapshot -> 'experience_years',
          'skill_codes', coalesce(f.profile_snapshot -> 'skill_codes', '[]'::jsonb),
          'has_cv', f.cv_file_id is not null,
          'interview_at', case when f.status = 'interview_scheduled' then f.interview_at end)
          order by f.applied_at desc, f.id)
        from (select * from filtered order by applied_at desc, id limit v_limit offset v_offset) f), '[]'::jsonb),
      'jobs', coalesce((
        select jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'status', j.status) order by j.title, j.id)
        from public.jobs j where j.id in (select job_id from visible)), '[]'::jsonb)
    )
  );
end $$;

/**
 * One application for the employer (brief §9 candidate detail), or null when the caller may not
 * see it. Marks it viewed (D-14: an internal timestamp, not a status).
 */
create function public.employer_application(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.applications;
  v_s jsonb;
  v_job public.jobs;
  v_cv public.candidate_files;
begin
  perform app.require_employer();
  select * into v from public.applications where id = p_id;
  if v.id is null or not app.can_view_job_applications(v.company_id, v.job_id) then
    return null;
  end if;
  if v.employer_viewed_at is null then
    update public.applications set employer_viewed_at = now() where id = v.id;
  end if;
  v_s := v.profile_snapshot;
  select * into v_job from public.jobs where id = v.job_id;
  select * into v_cv from public.candidate_files where id = v.cv_file_id;
  return jsonb_build_object(
    'application', jsonb_build_object(
      'id', v.id, 'status', v.status, 'applied_at', v.applied_at, 'status_changed_at', v.status_changed_at,
      'interview_at', v.interview_at, 'interview_location', v.interview_location, 'interview_note', v.interview_note),
    'job', jsonb_build_object('id', v_job.id, 'title', v_job.title, 'status', v_job.status,
                              'locality', app.locality_label(v_job.locality_id::text)),
    -- Exactly what the candidate agreed to share when applying (frozen snapshot, D-12).
    'candidate', jsonb_build_object(
      'full_name', v_s ->> 'full_name',
      'mobile_e164', v_s ->> 'mobile_e164',
      'locality', app.locality_label(v_s ->> 'locality_id'),
      'pincode', v_s ->> 'pincode',
      'education_code', v_s ->> 'education_code',
      'education_stream_code', v_s ->> 'education_stream_code',
      'institution_name', v_s ->> 'institution_name',
      'experience_code', v_s ->> 'experience_code',
      'experience_years', v_s -> 'experience_years',
      'previous_job_title', v_s ->> 'previous_job_title',
      'previous_sector', (select jsonb_build_object('en', s.label_en, 'te', s.label_te) from public.sectors s
                          where app.is_uuid(v_s ->> 'previous_sector_id') and s.id = (v_s ->> 'previous_sector_id')::uuid),
      'skill_codes', coalesce(v_s -> 'skill_codes', '[]'::jsonb),
      'skills_other', v_s -> 'skills_other',
      'preferred_role', v_s ->> 'preferred_role',
      'preferred_categories', coalesce((
        select jsonb_agg(jsonb_build_object('en', c.label_en, 'te', c.label_te) order by c.sort_order)
        from public.job_categories c
        where jsonb_typeof(v_s -> 'preferred_category_ids') = 'array'
          and c.id::text in (select jsonb_array_elements_text(v_s -> 'preferred_category_ids'))), '[]'::jsonb),
      'employment_type_codes', coalesce(v_s -> 'employment_type_codes', '[]'::jsonb),
      'shift_codes', coalesce(v_s -> 'shift_codes', '[]'::jsonb),
      'availability_code', v_s ->> 'availability_code',
      'available_from', v_s ->> 'available_from',
      'expected_salary_min', v_s -> 'expected_salary_min',
      'expected_salary_max', v_s -> 'expected_salary_max',
      'salary_period', v_s ->> 'salary_period',
      'salary_undisclosed', coalesce((v_s ->> 'salary_undisclosed')::boolean, false)),
    'sharing_notice_version', (
      select c.version from public.consents c
      where c.user_id = v.candidate_id and c.purpose = 'application_sharing_notice' and c.granted
        and c.created_at <= v.applied_at + interval '1 minute'
      order by c.created_at desc limit 1),
    'cv', case when v.cv_file_id is null then null else jsonb_build_object(
      'name', v_cv.original_name, 'mime', v_cv.mime,
      'available', coalesce(v_cv.scan_status <> 'infected', false)) end,
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'from', h.from_status, 'to', h.to_status, 'actor_kind', h.actor_kind,
        'actor', case when h.actor_kind = 'employer'
                      then (select ep.full_name from public.employer_profiles ep where ep.user_id = h.actor_id) end,
        'correction', h.is_correction, 'note', h.note, 'at', h.created_at) order by h.created_at desc, h.id)
      from public.application_status_history h where h.application_id = v.id), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'body', n.body, 'at', n.created_at, 'mine', n.author_id = auth.uid(),
        'author', (select ep.full_name from public.employer_profiles ep where ep.user_id = n.author_id))
        order by n.created_at desc, n.id)
      from public.application_notes n where n.application_id = v.id), '[]'::jsonb),
    'interviews', coalesce((
      select jsonb_agg(app.interview_json(i) order by i.starts_at desc, i.id)
      from public.interviews i where i.application_id = v.id), '[]'::jsonb),
    -- The candidate's other applications to this company that the caller may also see.
    'other_applications', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'job_title', j.title, 'status', o.status, 'applied_at', o.applied_at)
        order by o.applied_at desc)
      from public.applications o join public.jobs j on j.id = o.job_id
      where o.candidate_id = v.candidate_id and o.company_id = v.company_id and o.id <> v.id
        and app.can_view_job_applications(o.company_id, o.job_id)), '[]'::jsonb),
    'can', jsonb_build_object(
      'manage', app.has_company_permission(v.company_id, 'applications.manage'),
      'correct', app.has_company_permission(v.company_id, 'applications.correct'),
      'interviews', app.has_company_permission(v.company_id, 'interviews.manage'),
      'notes', app.has_company_permission(v.company_id, 'notes.write')),
    'correction_window_days', coalesce(
      (select (value #>> '{}')::int from public.app_settings where key = 'applications.correction_window_days'), 7)
  );
end $$;

/** Interviews the caller may see: scope 'upcoming' (active, from now) or 'past'. limit ≤ 100. */
create function public.employer_interviews(p_scope text default 'upcoming', p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_company uuid := app.my_company_id();
  v_limit int := greatest(1, least(coalesce(p_limit, 50), 100));
begin
  perform app.require_employer();
  if v_company is null then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    select jsonb_agg(x.item order by x.sort_key, x.id)
    from (
      select i.id,
             case when p_scope = 'past' then extract(epoch from now() - i.starts_at)
                  else extract(epoch from i.starts_at - now()) end as sort_key,
             app.interview_json(i) || jsonb_build_object(
               'candidate_name', a.profile_snapshot ->> 'full_name', 'job_id', a.job_id, 'job_title', j.title,
               'application_status', a.status) as item
      from public.interviews i
      join public.applications a on a.id = i.application_id
      join public.jobs j on j.id = a.job_id
      where i.company_id = v_company and app.can_view_job_applications(a.company_id, a.job_id)
        and case when p_scope = 'past'
                 then i.status in ('cancelled', 'completed') or i.starts_at < now()
                 else i.status in ('scheduled', 'rescheduled') and i.starts_at >= now() end
      order by 2, i.id
      limit v_limit
    ) x), '[]'::jsonb);
end $$;

-- ---------------- status pipeline ----------------
/**
 * Moves an application along the pipeline (applications.manage). A move outside the standard
 * transitions is a correction: applications.correct, a note (≥ 5 characters) and the correction
 * window. Interview Scheduled is set by scheduling an interview. Returns {ok, status, correction}
 * or {ok: false, error} with error in not_found | forbidden | invalid_status | unchanged |
 * use_schedule_interview | correction_forbidden | note_required | note_too_long | correction_window.
 */
create function public.employer_set_application_status(p_application uuid, p_status text, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.applications;
  v_to public.application_status;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_correction boolean := false;
  v_window int := coalesce(
    (select (value #>> '{}')::int from public.app_settings where key = 'applications.correction_window_days'), 7);
begin
  v := app.lock_visible_application(p_application);
  if v.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.has_company_permission(v.company_id, 'applications.manage') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_status is null or p_status not in (select unnest(enum_range(null::public.application_status))::text) then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;
  v_to := p_status::public.application_status;
  if v_to = v.status then
    return jsonb_build_object('ok', false, 'error', 'unchanged');
  end if;
  if v_to = 'interview_scheduled' then
    return jsonb_build_object('ok', false, 'error', 'use_schedule_interview');
  end if;
  if length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'error', 'note_too_long');
  end if;
  if not exists (select 1 from app.application_transitions t where t.from_status = v.status and t.to_status = v_to) then
    if not app.has_company_permission(v.company_id, 'applications.correct') then
      return jsonb_build_object('ok', false, 'error', 'correction_forbidden');
    end if;
    if v_note is null or length(v_note) < 5 then
      return jsonb_build_object('ok', false, 'error', 'note_required');
    end if;
    if v.status_changed_at < now() - make_interval(days => v_window) then
      return jsonb_build_object('ok', false, 'error', 'correction_window');
    end if;
    v_correction := true;
  end if;

  perform app.set_application_ctx(v_correction, v_note, false);
  update public.applications set status = v_to where id = v.id;
  perform app.clear_application_ctx();
  if v.status = 'interview_scheduled' then
    perform app.close_interviews(v.id);
  end if;

  perform app.write_audit('application.status_changed', 'applications', v.id::text,
    jsonb_build_object('status', v.status),
    jsonb_build_object('status', v_to, 'correction', v_correction, 'has_note', v_note is not null));
  return jsonb_build_object('ok', true, 'status', v_to, 'correction', v_correction);
end $$;

-- ---------------- internal notes ----------------
/** Adds an internal note (notes.write). Never shown to the candidate. Errors: not_found | forbidden | validation | rate_limited. */
create function public.add_application_note(p_application uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.applications;
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
  v_limit int := coalesce(
    (select (value #>> '{}')::int from public.app_settings where key = 'applications.notes_daily_limit'), 300);
begin
  v := app.lock_visible_application(p_application);
  if v.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.has_company_permission(v.company_id, 'notes.write') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_body = '' then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', jsonb_build_object('body', 'required'));
  end if;
  if length(v_body) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', jsonb_build_object('body', 'too_long'));
  end if;
  if not app.rate_limit('application_note', auth.uid()::text, v_limit, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  insert into public.application_notes (application_id, company_id, author_id, body)
  values (v.id, v.company_id, auth.uid(), v_body) returning id into v_id;
  -- The note text stays in the company's notes; the audit log records that one was written.
  perform app.write_audit('application.note_added', 'applications', v.id::text, null,
    jsonb_build_object('note_id', v_id));
  return jsonb_build_object('ok', true, 'note_id', v_id);
end $$;

-- ---------------- interviews ----------------
/**
 * Schedules an interview (interviews.manage) and moves the application to Interview Scheduled; the
 * candidate is notified by the status-history trigger. p: kind, starts_at, duration_minutes,
 * location, instructions (shown to the candidate), notes (internal). Errors: not_found | forbidden |
 * application_closed | interview_exists | validation (fields).
 */
create function public.schedule_interview(p_application uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.applications;
  v_p jsonb := coalesce(p, '{}'::jsonb);
  v_fields jsonb;
  v_active public.interviews;
  v_iv public.interviews;
begin
  v := app.lock_visible_application(p_application);
  if v.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.has_company_permission(v.company_id, 'interviews.manage') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v.status in ('selected', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'application_closed');
  end if;
  v_fields := app.interview_errors(v_p);
  if v_fields <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', v_fields);
  end if;
  select * into v_active from public.interviews
  where application_id = v.id and status in ('scheduled', 'rescheduled') for update;
  if v_active.id is not null then
    if v_active.starts_at > now() then
      return jsonb_build_object('ok', false, 'error', 'interview_exists', 'interview_id', v_active.id);
    end if;
    -- The previous round has taken place: a new round may be scheduled.
    update public.interviews set status = 'completed', updated_by = auth.uid(), updated_at = now()
    where id = v_active.id;
  end if;

  insert into public.interviews (application_id, company_id, kind, starts_at, duration_minutes, location,
                                 instructions, notes, created_by, updated_by)
  values (v.id, v.company_id, app.jtext(v_p, 'kind'), app.jtext(v_p, 'starts_at')::timestamptz,
          coalesce(app.jtext(v_p, 'duration_minutes')::int, 30), app.jtext(v_p, 'location'),
          app.jtext(v_p, 'instructions'), app.jtext(v_p, 'notes'), auth.uid(), auth.uid())
  returning * into v_iv;
  perform app.mirror_interview(v.id, v_iv);
  perform app.write_audit('interview.scheduled', 'interviews', v_iv.id::text, null,
    jsonb_build_object('application_id', v.id, 'kind', v_iv.kind, 'starts_at', v_iv.starts_at,
                       'from_status', v.status));
  return jsonb_build_object('ok', true, 'interview_id', v_iv.id);
end $$;

/** Changes an upcoming interview (interviews.manage); the candidate is notified of the new details. */
create function public.reschedule_interview(p_interview uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_iv public.interviews;
  v public.applications;
  v_p jsonb := coalesce(p, '{}'::jsonb);
  v_fields jsonb;
  v_new public.interviews;
begin
  select * into v_iv from public.interviews where id = p_interview;
  if v_iv.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v := app.lock_visible_application(v_iv.application_id);
  if v.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.has_company_permission(v.company_id, 'interviews.manage') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select * into v_iv from public.interviews where id = p_interview for update;
  if v_iv.status not in ('scheduled', 'rescheduled') then
    return jsonb_build_object('ok', false, 'error', 'not_active');
  end if;
  if v.status <> 'interview_scheduled' then
    return jsonb_build_object('ok', false, 'error', 'application_closed');
  end if;
  v_fields := app.interview_errors(v_p);
  if v_fields <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', v_fields);
  end if;
  update public.interviews
  set kind = app.jtext(v_p, 'kind'), starts_at = app.jtext(v_p, 'starts_at')::timestamptz,
      duration_minutes = coalesce(app.jtext(v_p, 'duration_minutes')::int, 30),
      location = app.jtext(v_p, 'location'), instructions = app.jtext(v_p, 'instructions'),
      notes = app.jtext(v_p, 'notes'), status = 'rescheduled', reschedule_count = reschedule_count + 1,
      updated_by = auth.uid(), updated_at = now()
  where id = v_iv.id
  returning * into v_new;
  perform app.mirror_interview(v.id, v_new);
  perform app.write_audit('interview.rescheduled', 'interviews', v_iv.id::text,
    jsonb_build_object('kind', v_iv.kind, 'starts_at', v_iv.starts_at),
    jsonb_build_object('kind', v_new.kind, 'starts_at', v_new.starts_at));
  return jsonb_build_object('ok', true, 'interview_id', v_iv.id);
end $$;

/**
 * Cancels an upcoming interview (interviews.manage, reason 3–500 characters, internal). The
 * candidate is told there is an update (no reason in the notification). The application keeps its
 * status; the employer may schedule again or move it on.
 */
create function public.cancel_interview(p_interview uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_iv public.interviews;
  v public.applications;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_title text;
begin
  select * into v_iv from public.interviews where id = p_interview;
  if v_iv.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v := app.lock_visible_application(v_iv.application_id);
  if v.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.has_company_permission(v.company_id, 'interviews.manage') then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if length(v_reason) < 3 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', jsonb_build_object('reason', 'required'));
  end if;
  if length(v_reason) > 500 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', jsonb_build_object('reason', 'too_long'));
  end if;
  select * into v_iv from public.interviews where id = p_interview for update;
  if v_iv.status not in ('scheduled', 'rescheduled') then
    return jsonb_build_object('ok', false, 'error', 'not_active');
  end if;
  update public.interviews
  set status = 'cancelled', cancel_reason = v_reason, updated_by = auth.uid(), updated_at = now()
  where id = v_iv.id;
  -- The employee app shows the application's interview details: remove the cancelled ones.
  if v.interview_at is not distinct from v_iv.starts_at then
    update public.applications set interview_at = null, interview_location = null, interview_note = null
    where id = v.id;
  end if;
  select j.title into v_title from public.jobs j where j.id = v.job_id;
  perform app.notify(v.candidate_id, 'application_updated',
    jsonb_build_object('application_id', v.id, 'job', v_title),
    '/application/' || v.id, 'interview_cancelled:' || v_iv.id);
  perform app.write_audit('interview.cancelled', 'interviews', v_iv.id::text,
    jsonb_build_object('status', v_iv.status, 'starts_at', v_iv.starts_at),
    jsonb_build_object('status', 'cancelled', 'application_id', v.id));
  return jsonb_build_object('ok', true, 'interview_id', v_iv.id);
end $$;

-- ---------------- CV access ----------------
/**
 * Authorises one CV download for an application the caller may see, records it in the data
 * access log and the audit log, and returns the private object path. The portal server then
 * issues a 60-second signed URL; employers have no storage policy and no public CV URL exists.
 * Errors: not_found | no_cv | cv_unavailable | rate_limited.
 */
create function public.employer_cv_access(p_application uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.applications;
  v_cv public.candidate_files;
  v_limit int := coalesce(
    (select (value #>> '{}')::int from public.app_settings where key = 'applications.cv_daily_limit'), 200);
begin
  perform app.require_employer();
  select * into v from public.applications where id = p_application;
  if v.id is null or not app.can_view_job_applications(v.company_id, v.job_id) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v.cv_file_id is null then
    return jsonb_build_object('ok', false, 'error', 'no_cv');
  end if;
  select * into v_cv from public.candidate_files where id = v.cv_file_id;
  if v_cv.id is null or v_cv.scan_status = 'infected' or not exists (
    select 1 from storage.objects o where o.bucket_id = 'candidate-files' and o.name = v_cv.storage_path
  ) then
    return jsonb_build_object('ok', false, 'error', 'cv_unavailable');
  end if;
  if not app.rate_limit('cv_download', auth.uid()::text, v_limit, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  insert into audit.data_access_log (actor_id, subject_candidate_id, application_id, access_kind)
  values (auth.uid(), v.candidate_id, v.id, 'cv_signed_url');
  perform app.write_audit('application.cv_downloaded', 'applications', v.id::text, null,
    jsonb_build_object('file_id', v_cv.id));
  return jsonb_build_object('ok', true, 'path', v_cv.storage_path, 'name', v_cv.original_name, 'mime', v_cv.mime);
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.locality_label(text), app.lock_visible_application(uuid),
  app.set_application_ctx(boolean, text, boolean), app.clear_application_ctx(), app.interview_errors(jsonb),
  app.mirror_interview(uuid, public.interviews), app.interview_json(public.interviews), app.close_interviews(uuid)
  from public, anon, authenticated;
revoke execute on function public.employer_applicants(jsonb), public.employer_application(uuid),
  public.employer_interviews(text, int), public.employer_set_application_status(uuid, text, text),
  public.add_application_note(uuid, text), public.schedule_interview(uuid, jsonb),
  public.reschedule_interview(uuid, jsonb), public.cancel_interview(uuid, text), public.employer_cv_access(uuid)
  from public, anon;
grant execute on function public.employer_applicants(jsonb), public.employer_application(uuid),
  public.employer_interviews(text, int), public.employer_set_application_status(uuid, text, text),
  public.add_application_note(uuid, text), public.schedule_interview(uuid, jsonb),
  public.reschedule_interview(uuid, jsonb), public.cancel_interview(uuid, text), public.employer_cv_access(uuid)
  to authenticated;
grant execute on all functions in schema app to service_role;
