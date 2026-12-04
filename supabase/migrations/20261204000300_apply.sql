-- Employee S6 (part 1): apply to a job and the candidate's own applications
-- (EMP-012/013/014/015, E-08/E-09/E-10; ARCHITECTURE §5.3, D-11, D-12, D-15).
--
-- Applications are created only here. Status changes stay employer/admin-only (slice S8 RPC); the
-- candidate can read their own rows but never write them (RLS grants no insert/update).

insert into public.app_settings (key, value, is_public, description) values
  ('applications.sharing_notice_version', '"v1"', false,
   'Version of the "What the employer will see" notice recorded with each application'),
  ('applications.daily_limit', '30', false, 'Most applications one candidate can send per day')
on conflict (key) do nothing;

/**
 * Whether a job takes applications right now: active, not expired, last date to apply not passed
 * (India time), company active, in an active launch city. The same rule as the public listing plus
 * the deadline (PRD §19 "job expires during application").
 */
create function app.job_accepts_applications(p_job_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.jobs j
    join public.companies c on c.id = j.company_id
    join public.cities ci on ci.id = j.city_id
    where j.id = p_job_id
      and j.status = 'active'
      and j.expires_at > now()
      and (j.application_deadline is null
           or j.application_deadline >= (now() at time zone 'Asia/Kolkata')::date)
      and c.account_status = 'active'
      and ci.is_active
      and ci.is_launch_city
  )
$$;

/** The summary the app shows for one application (no profile data). */
create function app.application_summary(p_app public.applications) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p_app.id,
    'job_id', p_app.job_id,
    'status', p_app.status,
    'applied_at', p_app.applied_at,
    'status_changed_at', p_app.status_changed_at,
    'interview_at', p_app.interview_at,
    'job_title', j.title,
    'company_name', c.name,
    'company_verified', c.verification_state = 'verified',
    'locality_id', j.locality_id,
    'category_id', j.category_id,
    'job_open', app.job_accepts_applications(j.id)
  )
  from public.jobs j
  join public.companies c on c.id = j.company_id
  where j.id = p_app.job_id
$$;

/**
 * Apply with the current profile and active CV (EMP-012). Idempotent (EMP-013):
 *   - the same idempotency key returns the same application (double tap, retry after a timeout);
 *   - a second application to the same job returns the existing one with existing = true.
 * Returns { ok: true, existing, application } or { ok: false, error } with error in
 *   profile_incomplete | job_closed | rate_limited | invalid_request.
 * User errors are returned, not raised, so the rate-limit counter is kept.
 */
create function public.apply_to_job(p_job_id uuid, p_idempotency_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_app public.applications;
  v_p public.candidate_profiles;
  v_cv public.candidate_files;
  v_snapshot jsonb;
  v_version text := coalesce(
    (select value #>> '{}' from public.app_settings where key = 'applications.sharing_notice_version'), 'v1');
  v_limit int := coalesce(
    (select (value #>> '{}')::int from public.app_settings where key = 'applications.daily_limit'), 30);
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  if p_job_id is null or p_idempotency_key is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_request');
  end if;

  -- Retries and duplicates first: they succeed even if the job closed in the meantime.
  select * into v_app from public.applications
  where candidate_id = v_uid and idempotency_key = p_idempotency_key;
  if found then
    if v_app.job_id <> p_job_id then
      return jsonb_build_object('ok', false, 'error', 'invalid_request');
    end if;
    return jsonb_build_object('ok', true, 'existing', false, 'application', app.application_summary(v_app));
  end if;
  select * into v_app from public.applications where candidate_id = v_uid and job_id = p_job_id;
  if found then
    return jsonb_build_object('ok', true, 'existing', true, 'application', app.application_summary(v_app));
  end if;

  if not app.can_browse_jobs() then
    return jsonb_build_object('ok', false, 'error', 'profile_incomplete');
  end if;
  if not app.job_accepts_applications(p_job_id) then
    return jsonb_build_object('ok', false, 'error', 'job_closed');
  end if;
  if not app.rate_limit('apply', v_uid::text, v_limit, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  select * into v_p from public.candidate_profiles where user_id = v_uid;
  select * into v_cv from public.candidate_files
  where candidate_id = v_uid and status = 'active' and scan_status <> 'infected'
  order by created_at desc limit 1;

  -- What the employer sees, frozen now (PRD §13.1, D-12). Codes and ids only; labels are resolved
  -- in the apps so the employer reads them in their own language.
  v_snapshot := jsonb_build_object(
    'version', 1,
    'full_name', v_p.full_name,
    'mobile_e164', v_p.mobile_e164,
    'locality_id', v_p.locality_id,
    'pincode', v_p.pincode,
    'education_code', v_p.education_code,
    'education_stream_code', v_p.education_stream_code,
    'institution_name', v_p.institution_name,
    'experience_code', v_p.experience_code,
    'experience_years', v_p.experience_years,
    'previous_job_title', v_p.previous_job_title,
    'previous_sector_id', v_p.previous_sector_id,
    'skill_codes', to_jsonb(v_p.skill_codes),
    'skills_other', to_jsonb(v_p.skills_other),
    'preferred_role', v_p.preferred_role,
    'preferred_category_ids', coalesce((
      select jsonb_agg(c.category_id order by c.category_id)
      from public.candidate_preferred_categories c where c.candidate_id = v_uid), '[]'::jsonb),
    'employment_type_codes', to_jsonb(v_p.employment_type_codes),
    'shift_codes', to_jsonb(v_p.shift_codes),
    'availability_code', v_p.availability_code,
    'available_from', v_p.available_from,
    'expected_salary_min', case when v_p.salary_undisclosed then null else v_p.expected_salary_min end,
    'expected_salary_max', case when v_p.salary_undisclosed then null else v_p.expected_salary_max end,
    'salary_period', case when v_p.salary_undisclosed then null else v_p.salary_period end,
    'salary_undisclosed', v_p.salary_undisclosed,
    'cv', case when v_cv.id is null then null
          else jsonb_build_object('file_id', v_cv.id, 'name', v_cv.original_name, 'mime', v_cv.mime) end
  );

  insert into public.applications (job_id, company_id, candidate_id, profile_snapshot, cv_file_id, idempotency_key)
  values (p_job_id, (select company_id from public.jobs where id = p_job_id), v_uid, v_snapshot, v_cv.id,
          p_idempotency_key)
  on conflict do nothing
  returning * into v_app;
  if v_app.id is null then
    -- Lost a race with a concurrent request for the same job.
    select * into v_app from public.applications where candidate_id = v_uid and job_id = p_job_id;
    return jsonb_build_object('ok', true, 'existing', true, 'application', app.application_summary(v_app));
  end if;

  -- The candidate acknowledged the sharing notice on the confirm sheet (D-12).
  insert into public.consents (user_id, purpose, version, granted)
  values (v_uid, 'application_sharing_notice', v_version, true);

  -- Employer heads-up, delivered by the notification worker (S8). Ids only, never profile data.
  insert into public.notification_outbox (channel, recipient_user_id, template, params, dedupe_key)
  select 'email', cm.user_id, 'employer_new_application',
    jsonb_build_object('application_id', v_app.id, 'job_id', p_job_id),
    'new_application:' || v_app.id || ':' || cm.user_id
  from public.company_members cm
  where cm.company_id = v_app.company_id
  on conflict (dedupe_key) do nothing;

  perform app.write_audit('application.submitted', 'applications', v_app.id::text, null,
    jsonb_build_object('job_id', p_job_id, 'has_cv', v_cv.id is not null));
  perform public.track_event('application_submitted',
    jsonb_build_object('job_id', p_job_id, 'application_id', v_app.id, 'has_cv', v_cv.id is not null));

  return jsonb_build_object('ok', true, 'existing', false, 'application', app.application_summary(v_app));
end $$;

/** The candidate's applications, most recently changed first (E-09). */
create function public.my_applications() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    select jsonb_agg(app.application_summary(a) order by a.status_changed_at desc, a.applied_at desc)
    from public.applications a
    where a.candidate_id = v_uid
  ), '[]'::jsonb);
end $$;

/**
 * One of the candidate's applications (E-10): the summary, interview details, the status timeline
 * and exactly what was sent. Null when it is not theirs.
 */
create function public.my_application(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_app public.applications;
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  select * into v_app from public.applications where id = p_id and candidate_id = v_uid;
  if not found then
    return null;
  end if;
  return app.application_summary(v_app) || jsonb_build_object(
    'interview_location', v_app.interview_location,
    'interview_note', v_app.interview_note,
    'snapshot', v_app.profile_snapshot,
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.created_at)
        order by h.created_at, h.id)
      from public.application_status_history h
      where h.application_id = v_app.id
    ), '[]'::jsonb)
  );
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.job_accepts_applications(uuid), app.application_summary(public.applications)
  from public, anon, authenticated;
revoke execute on function public.apply_to_job(uuid, uuid), public.my_applications(), public.my_application(uuid)
  from public, anon;
grant execute on function public.apply_to_job(uuid, uuid), public.my_applications(), public.my_application(uuid)
  to authenticated;
grant execute on all functions in schema app to service_role;
