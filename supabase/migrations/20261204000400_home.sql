-- Employee S3: Home dashboard feed (brief §5; EMPLOYEE_APP_GAP_ANALYSIS.md S3; D-73).
--
-- One read for the Home tab: recommended jobs with a transparent rule-based score (and the reasons
-- shown to the candidate), recently posted, near you, featured, popular categories, and the
-- Samarth Rewards banner values. Everything comes from the gated public_jobs view.

insert into public.app_settings (key, value, is_public, description) values
  ('home.recommendation_weights',
   '{"category":40,"area":30,"preferred_area":20,"education":10,"experience":10,"skill":5,"skills_max":15,"job_type":5,"shift":5}',
   false,
   'Points per matching rule for Home recommendations (D-73). A job needs a category or area match to be recommended.'),
  ('home.section_size', '6', false, 'Jobs per Home section'),
  ('rewards.amount_per_referral', '20', true, 'Rupees credited per eligible referral (D-67; ledger arrives in S7)'),
  ('rewards.block_size', '5', true, 'Eligible referrals per unlocked reward block (D-67)')
on conflict (key) do nothing;

/** Card fields for one listed job (the same shape search_jobs returns). */
create function app.job_card(p public.public_jobs) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'company_id', p.company_id, 'company_name', p.company_name,
    'company_verified', p.company_verified, 'sector_id', p.sector_id, 'category_id', p.category_id,
    'locality_id', p.locality_id, 'salary_min', p.salary_min, 'salary_max', p.salary_max,
    'salary_period', p.salary_period, 'salary_disclosed', p.salary_disclosed,
    'employment_type_code', p.employment_type_code, 'shift_codes', p.shift_codes,
    'experience_code', p.experience_code, 'vacancies', p.vacancies, 'is_featured', p.is_featured,
    'published_at', p.published_at, 'expires_at', p.expires_at,
    'application_deadline', p.application_deadline)
$$;

/** Numeric rank of an education or experience code, from taxonomy meta (null = not comparable). */
create function app.taxonomy_rank(p_kind public.taxonomy_kind, p_code text, p_key text) returns numeric
language sql stable set search_path = '' as $$
  select (t.meta ->> p_key)::numeric from public.taxonomy_options t where t.kind = p_kind and t.code = p_code
$$;

/**
 * The Home tab in one call. Recommendation rules (all must be transparent to the candidate):
 *   category      job category is one of the candidate's preferred categories
 *   area          job is in the candidate's own area; preferred_area: in one of their preferred areas
 *   education     the candidate meets the job's minimum education (jobs above it are not recommended)
 *   experience    the candidate meets the job's experience band (jobs above it are not recommended)
 *   skills        skills in common (points per skill, capped)
 *   job_type / shift  matches the candidate's preferred job types / shifts
 * A job needs a category or area match. Jobs already applied to are left out. Points come from
 * app_settings 'home.recommendation_weights'.
 */
create function public.home_feed() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_p public.candidate_profiles;
  v_cats uuid[];
  v_w jsonb := coalesce((select value from public.app_settings where key = 'home.recommendation_weights'), '{}');
  v_n int := least(greatest(coalesce(
    (select (value #>> '{}')::int from public.app_settings where key = 'home.section_size'), 6), 1), 20);
  v_edu numeric;
  v_exp numeric;
  v_result jsonb;
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  if not app.can_browse_jobs() then
    raise exception 'profile_incomplete' using errcode = 'P0001';
  end if;

  select * into v_p from public.candidate_profiles where user_id = v_uid;
  v_cats := array(select category_id from public.candidate_preferred_categories where candidate_id = v_uid);
  v_edu := app.taxonomy_rank('education', v_p.education_code, 'rank');
  v_exp := app.taxonomy_rank('experience_band', v_p.experience_code, 'min_years');

  with live as (
    select pj.id, pj.category_id, pj.locality_id, pj.education_min_code, pj.experience_code,
      pj.skill_codes, pj.employment_type_code, pj.shift_codes, pj.is_featured, pj.published_at,
      app.job_card(pj) as card
    from public.public_jobs pj
  ),
  scored as (
    select l.*,
      coalesce(l.category_id = any (v_cats), false) as m_category,
      coalesce(l.locality_id = v_p.locality_id, false) as m_area,
      coalesce(l.locality_id = any (v_p.preferred_locality_ids), false) as m_pref_area,
      (l.education_min_code is null
        or app.taxonomy_rank('education', l.education_min_code, 'rank') is null
        or coalesce(v_edu, -1) >= app.taxonomy_rank('education', l.education_min_code, 'rank')) as m_education,
      (l.experience_code is null
        or coalesce(v_exp, 0) >= coalesce(app.taxonomy_rank('experience_band', l.experience_code, 'min_years'), 0))
        as m_experience,
      cardinality(array(select unnest(l.skill_codes) intersect select unnest(v_p.skill_codes))) as n_skills,
      coalesce(l.employment_type_code = any (v_p.employment_type_codes), false) as m_job_type,
      coalesce(l.shift_codes && v_p.shift_codes, false) as m_shift
    from live l
    where not exists (select 1 from public.applications a where a.candidate_id = v_uid and a.job_id = l.id)
  ),
  ranked as (
    select s.*,
      (case when s.m_category then coalesce((v_w ->> 'category')::int, 40) else 0 end
       + case when s.m_area then coalesce((v_w ->> 'area')::int, 30)
              when s.m_pref_area then coalesce((v_w ->> 'preferred_area')::int, 20) else 0 end
       + case when s.m_education then coalesce((v_w ->> 'education')::int, 10) else 0 end
       + case when s.m_experience then coalesce((v_w ->> 'experience')::int, 10) else 0 end
       + least(s.n_skills * coalesce((v_w ->> 'skill')::int, 5), coalesce((v_w ->> 'skills_max')::int, 15))
       + case when s.m_job_type then coalesce((v_w ->> 'job_type')::int, 5) else 0 end
       + case when s.m_shift then coalesce((v_w ->> 'shift')::int, 5) else 0 end) as score
    from scored s
    where (s.m_category or s.m_area or s.m_pref_area) and s.m_education and s.m_experience
  ),
  recommended as (
    select r.* from ranked r order by r.score desc, r.is_featured desc, r.published_at desc, r.id limit v_n
  ),
  near as (
    select l.* from live l
    where l.locality_id = v_p.locality_id or l.locality_id = any (v_p.preferred_locality_ids)
    order by (l.locality_id = v_p.locality_id) desc, l.published_at desc, l.id limit v_n
  ),
  recent as (
    select l.* from live l
    where l.published_at > now() - interval '7 days'
    order by l.published_at desc, l.id limit v_n
  ),
  featured as (
    select l.* from live l where l.is_featured order by l.published_at desc, l.id limit v_n
  ),
  categories as (
    select l.category_id as id, count(*) as jobs from live l
    where l.category_id is not null
    group by l.category_id order by count(*) desc, l.category_id limit 8
  )
  select jsonb_build_object(
    'total_jobs', (select count(*) from live),
    'recommended', coalesce((select jsonb_agg(
        r.card || jsonb_build_object('score', r.score, 'reasons', to_jsonb(array_remove(array[
          case when r.m_category then 'category' end,
          case when r.m_area then 'area' when r.m_pref_area then 'preferred_area' end,
          case when r.n_skills > 0 then 'skills' end,
          case when r.education_min_code is not null and r.m_education then 'education' end,
          case when r.experience_code is not null and r.m_experience then 'experience' end,
          case when r.m_job_type then 'job_type' end,
          case when r.m_shift then 'shift' end], null)))
        order by r.score desc, r.is_featured desc, r.published_at desc, r.id) from recommended r), '[]'),
    'near', coalesce((select jsonb_agg(n.card
        order by (n.locality_id = v_p.locality_id) desc, n.published_at desc, n.id) from near n), '[]'),
    'recent', coalesce((select jsonb_agg(x.card order by x.published_at desc, x.id) from recent x), '[]'),
    'featured', coalesce((select jsonb_agg(f.card order by f.published_at desc, f.id) from featured f), '[]'),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'jobs', c.jobs)
        order by c.jobs desc, c.id) from categories c), '[]'),
    'rewards', jsonb_build_object(
      'code', (select code from public.referral_codes where user_id = v_uid),
      'amount_per_referral', coalesce(
        (select (value #>> '{}')::int from public.app_settings where key = 'rewards.amount_per_referral'), 20),
      'block_size', coalesce(
        (select (value #>> '{}')::int from public.app_settings where key = 'rewards.block_size'), 5))
  ) into v_result;
  return v_result;
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.job_card(public.public_jobs),
  app.taxonomy_rank(public.taxonomy_kind, text, text) from public, anon, authenticated;
revoke execute on function public.home_feed() from public, anon;
grant execute on function public.home_feed() to authenticated;
grant execute on all functions in schema app to service_role;
