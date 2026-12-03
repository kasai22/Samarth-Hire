-- Employee S4/S5 — job discovery, job detail, saved jobs and job reports
-- (EMP-009/010/011/018/019, EMPLOYEE_APP_GAP_ANALYSIS.md S4–S5).
--
-- Everything reads the public_jobs view, which already limits results to active, unexpired jobs of
-- active companies in the launch city, and only for callers allowed to browse (D-65). search_jobs
-- and get_public_job run as the caller, so the view's gate and RLS apply unchanged.

-- ---------------- search ----------------
-- Monthly equivalent of a pay figure, used by the minimum-pay filter and the "highest pay" sort.
create function app.monthly_pay(p_amount int, p_period public.salary_period) returns numeric
language sql immutable set search_path = '' as $$
  select case p_period when 'month' then p_amount when 'week' then p_amount * 4.33 when 'day' then p_amount * 26 end
$$;

-- Prefix query from free text: "ware help" matches "Warehouse helper".
create function app.prefix_tsquery(p_text text) returns tsquery
language sql immutable set search_path = '' as $$
  select case when s is null or s = '' then null else to_tsquery('simple', s) end
  from (
    select string_agg(w || ':*', ' & ') as s
    from (
      select regexp_replace(w, '[^[:alnum:]]', '', 'g') as w
      from regexp_split_to_table(lower(coalesce(p_text, '')), '\s+') w
    ) t
    where w <> ''
  ) q
$$;

create function app.jsonb_uuids(p jsonb) returns uuid[]
language sql immutable set search_path = '' as $$
  select nullif(array(select jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]' end)::uuid), '{}')
$$;
create function app.jsonb_texts(p jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select nullif(array(select jsonb_array_elements_text(case when jsonb_typeof(p) = 'array' then p else '[]' end)), '{}')
$$;

/**
 * Job search for the app. Filters (all optional, combined with AND; values inside one filter OR):
 *   q, category_ids, sector_ids, locality_ids, experience_codes, employment_types, shift_codes,
 *   salary_min (monthly rupees; only jobs that disclose pay), posted_within_days.
 * Sort: relevant (featured, then text match, then newest) | newest | salary.
 * Returns { total, items[] } with card fields; labels come from reference data in the app.
 */
create function public.search_jobs(
  p_filters jsonb default '{}',
  p_sort text default 'relevant',
  p_limit int default 20,
  p_offset int default 0
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_q text := nullif(btrim(left(coalesce(p_filters ->> 'q', ''), 100)), '');
  v_tsq tsquery := app.prefix_tsquery(v_q);
  v_like text := '%' || replace(replace(replace(coalesce(v_q, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_cats uuid[] := app.jsonb_uuids(p_filters -> 'category_ids');
  v_sectors uuid[] := app.jsonb_uuids(p_filters -> 'sector_ids');
  v_locs uuid[] := app.jsonb_uuids(p_filters -> 'locality_ids');
  v_exp text[] := app.jsonb_texts(p_filters -> 'experience_codes');
  v_types text[] := app.jsonb_texts(p_filters -> 'employment_types');
  v_shifts text[] := app.jsonb_texts(p_filters -> 'shift_codes');
  v_pay int := nullif((p_filters ->> 'salary_min')::int, 0);
  v_days int := nullif((p_filters ->> 'posted_within_days')::int, 0);
  v_limit int := least(greatest(coalesce(p_limit, 20), 0), 30);
  v_offset int := least(greatest(coalesce(p_offset, 0), 0), 1000);
  v_sort text := case when p_sort in ('relevant', 'newest', 'salary') then p_sort else 'relevant' end;
  v_result jsonb;
begin
  with matched as (
    select pj.*,
      app.monthly_pay(coalesce(pj.salary_max, pj.salary_min), pj.salary_period) as monthly,
      case when v_tsq is null then 0 else ts_rank(pj.search_doc, v_tsq) end as rank
    from public.public_jobs pj
    where (v_q is null
           or (v_tsq is not null and pj.search_doc @@ v_tsq)
           or pj.title ilike v_like
           or pj.company_name ilike v_like)
      and (v_cats is null or pj.category_id = any (v_cats))
      and (v_sectors is null or pj.sector_id = any (v_sectors))
      and (v_locs is null or pj.locality_id = any (v_locs))
      and (v_exp is null or pj.experience_code = any (v_exp))
      and (v_types is null or pj.employment_type_code = any (v_types))
      and (v_shifts is null or pj.shift_codes && v_shifts)
      and (v_pay is null or (pj.salary_disclosed
           and app.monthly_pay(coalesce(pj.salary_max, pj.salary_min), pj.salary_period) >= v_pay))
      and (v_days is null or pj.published_at > now() - make_interval(days => v_days))
  ),
  page as (
    select * from matched
    order by
      case when v_sort = 'relevant' then is_featured end desc,
      case when v_sort = 'relevant' then rank end desc,
      case when v_sort = 'salary' then monthly end desc nulls last,
      published_at desc,
      id
    limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'title', title, 'company_id', company_id, 'company_name', company_name,
        'company_verified', company_verified, 'sector_id', sector_id, 'category_id', category_id,
        'locality_id', locality_id, 'salary_min', salary_min, 'salary_max', salary_max,
        'salary_period', salary_period, 'salary_disclosed', salary_disclosed,
        'employment_type_code', employment_type_code, 'shift_codes', shift_codes,
        'experience_code', experience_code, 'vacancies', vacancies, 'is_featured', is_featured,
        'published_at', published_at, 'expires_at', expires_at,
        'application_deadline', application_deadline
      ) order by
        case when v_sort = 'relevant' then is_featured end desc,
        case when v_sort = 'relevant' then rank end desc,
        case when v_sort = 'salary' then monthly end desc nulls last,
        published_at desc,
        id)
      from page), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $$;

-- ---------------- job detail ----------------
/**
 * One job for the detail screen. { available: true, job, saved } while it is listed;
 * { available: false, saved } once it is paused, closed, expired or removed (no details leak).
 */
create function public.get_public_job(p_id uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_job jsonb;
  v_saved boolean := exists (
    select 1 from public.saved_jobs s where s.candidate_id = auth.uid() and s.job_id = p_id
  );
begin
  select to_jsonb(pj) - 'search_doc' into v_job from public.public_jobs pj where pj.id = p_id;
  if v_job is null then
    return jsonb_build_object('available', false, 'saved', v_saved);
  end if;
  return jsonb_build_object('available', true, 'job', v_job, 'saved', v_saved);
end $$;

-- ---------------- saved jobs ----------------
insert into public.app_settings (key, value, is_public, description) values
  ('saved_jobs.max', '200', false, 'Most jobs a candidate can keep saved')
on conflict (key) do nothing;

-- Saving goes through set_job_saved so only listed jobs can be saved and the cap holds.
revoke insert on public.saved_jobs from authenticated;

create function public.set_job_saved(p_job_id uuid, p_saved boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_max int := coalesce((select (value #>> '{}')::int from public.app_settings where key = 'saved_jobs.max'), 200);
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  if not p_saved then
    delete from public.saved_jobs where candidate_id = v_uid and job_id = p_job_id;
    return jsonb_build_object('ok', true, 'saved', false);
  end if;
  if not app.can_browse_jobs() then
    return jsonb_build_object('ok', false, 'error', 'profile_incomplete');
  end if;
  if exists (select 1 from public.saved_jobs where candidate_id = v_uid and job_id = p_job_id) then
    return jsonb_build_object('ok', true, 'saved', true);
  end if;
  if not exists (select 1 from public.public_jobs where id = p_job_id) then
    return jsonb_build_object('ok', false, 'error', 'job_unavailable');
  end if;
  if (select count(*) from public.saved_jobs where candidate_id = v_uid) >= v_max then
    return jsonb_build_object('ok', false, 'error', 'saved_limit');
  end if;
  insert into public.saved_jobs (candidate_id, job_id) values (v_uid, p_job_id);
  return jsonb_build_object('ok', true, 'saved', true);
end $$;

/**
 * The candidate's saved jobs, newest first. Jobs no longer listed stay in the list as
 * "no longer available" with their title and company only, so the candidate can tidy up.
 */
create function public.my_saved_jobs() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    select jsonb_agg(
      case when pj.id is not null then
        jsonb_build_object(
          'id', pj.id, 'available', true, 'saved_at', s.created_at, 'title', pj.title,
          'company_id', pj.company_id, 'company_name', pj.company_name,
          'company_verified', pj.company_verified, 'sector_id', pj.sector_id,
          'category_id', pj.category_id, 'locality_id', pj.locality_id,
          'salary_min', pj.salary_min, 'salary_max', pj.salary_max,
          'salary_period', pj.salary_period, 'salary_disclosed', pj.salary_disclosed,
          'employment_type_code', pj.employment_type_code, 'shift_codes', pj.shift_codes,
          'experience_code', pj.experience_code, 'vacancies', pj.vacancies,
          'is_featured', pj.is_featured, 'published_at', pj.published_at,
          'expires_at', pj.expires_at, 'application_deadline', pj.application_deadline)
      else
        jsonb_build_object('id', j.id, 'available', false, 'saved_at', s.created_at,
          'title', j.title, 'company_name', c.name)
      end
      order by s.created_at desc)
    from public.saved_jobs s
    join public.jobs j on j.id = s.job_id
    join public.companies c on c.id = j.company_id
    left join public.public_jobs pj on pj.id = s.job_id
    where s.candidate_id = v_uid
  ), '[]'::jsonb);
end $$;

-- ---------------- reports (EMP-019, BR-013) ----------------
/**
 * Reports a job to the moderation queue. One open report per person and job (asking again returns
 * the existing one); reasons come from the report_reason taxonomy; "other" needs a few words.
 * User errors are returned, not raised, so the rate-limit counter is kept.
 */
create function public.report_job(p_job_id uuid, p_reason_code text, p_description text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role;
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_id uuid;
begin
  if v_uid is null or not app.is_active_user() then
    raise exception 'not_signed_in' using errcode = 'insufficient_privilege';
  end if;
  select role into v_role from public.profiles where user_id = v_uid;
  if not app.is_taxonomy_code('report_reason', p_reason_code) then
    return jsonb_build_object('ok', false, 'error', 'invalid_reason');
  end if;
  if p_reason_code = 'other' and coalesce(length(v_desc), 0) < 10 then
    return jsonb_build_object('ok', false, 'error', 'description_required');
  end if;
  if v_desc is not null and length(v_desc) > 1000 then
    return jsonb_build_object('ok', false, 'error', 'description_too_long');
  end if;
  if not exists (select 1 from public.jobs where id = p_job_id and status <> 'draft') then
    return jsonb_build_object('ok', false, 'error', 'job_not_found');
  end if;
  select id into v_id from public.reports
  where reporter_user_id = v_uid and target_type = 'job' and target_id = p_job_id
    and status in ('open', 'investigating');
  if found then
    return jsonb_build_object('ok', true, 'id', v_id, 'existing', true);
  end if;
  if not app.rate_limit('report', v_uid::text, 10, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  insert into public.reports (reporter_user_id, reporter_role, target_type, target_id, reason_code, description)
  values (v_uid, v_role, 'job', p_job_id, p_reason_code, v_desc)
  returning id into v_id;
  perform app.write_audit('report.created', 'reports', v_id::text, null,
    jsonb_build_object('target_type', 'job', 'target_id', p_job_id, 'reason_code', p_reason_code));
  return jsonb_build_object('ok', true, 'id', v_id, 'existing', false);
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.monthly_pay(int, public.salary_period), app.prefix_tsquery(text),
  app.jsonb_uuids(jsonb), app.jsonb_texts(jsonb) from public;
-- search_jobs runs as the caller and needs these helpers.
grant execute on function app.monthly_pay(int, public.salary_period), app.prefix_tsquery(text),
  app.jsonb_uuids(jsonb), app.jsonb_texts(jsonb) to authenticated, service_role;
revoke execute on function public.search_jobs(jsonb, text, int, int), public.get_public_job(uuid),
  public.set_job_saved(uuid, boolean), public.my_saved_jobs(), public.report_job(uuid, text, text)
  from public, anon;
grant execute on function public.search_jobs(jsonb, text, int, int), public.get_public_job(uuid),
  public.set_job_saved(uuid, boolean), public.my_saved_jobs(), public.report_job(uuid, text, text)
  to authenticated;
