-- Release Phase 2 — employer insights: dashboard KPIs (E3), analytics (E7) and per-job view counts.
--
-- Scope rules are the existing ones: a member sees the jobs app.can_view_job allows (Owner/HR Admin
-- all, Recruiter/Hiring Manager assigned) and application figures only with an applications
-- permission for that job (app.can_view_job_applications, active company only, D-50). Money figures
-- need billing.view. A figure the caller may not see is null ("not available"), never 0.

-- =====================================================================================
-- Per-job daily views and apply starts (job_daily_stats existed but was never written).
-- Counted from the employee app's job_viewed / application_started events, which track_event
-- already rate-limits (300/hour per user or device). Views are not unique visitors.
-- =====================================================================================
insert into public.app_settings (key, value, is_public, description) values
  ('analytics.job_views_since', to_jsonb(now()), false,
   'When per-job view counting started (E7). Views before this time were not counted.')
on conflict (key) do nothing;

create function app.count_job_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_job uuid;
begin
  if new.props ->> 'job_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  v_job := (new.props ->> 'job_id')::uuid;
  if not exists (select 1 from public.jobs where id = v_job and status = 'active') then
    return null;
  end if;
  insert into public.job_daily_stats (job_id, day, views, apply_starts)
  values (v_job, (now() at time zone 'Asia/Kolkata')::date,
          (new.event = 'job_viewed')::int, (new.event = 'application_started')::int)
  on conflict (job_id, day) do update
    set views = public.job_daily_stats.views + excluded.views,
        apply_starts = public.job_daily_stats.apply_starts + excluded.apply_starts;
  return null;
end $$;

create trigger analytics_events_job_stats after insert on public.analytics_events
  for each row when (new.event in ('job_viewed', 'application_started'))
  execute function app.count_job_event();

/** Did the application ever reach one of these statuses (current status or history)? */
create function app.application_reached(p_application uuid, p_status public.application_status, p_any text[])
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_status::text = any (p_any)
      or exists (select 1 from public.application_status_history h
                 where h.application_id = p_application and h.to_status::text = any (p_any))
$$;

-- =====================================================================================
-- E3 dashboard
-- =====================================================================================
create function public.employer_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_company uuid := app.my_company_id();
  v_apps boolean;
  v_billing boolean;
begin
  if v_company is null then
    return null;
  end if;
  v_apps := app.has_company_permission(v_company, 'applications.view_all')
         or app.has_company_permission(v_company, 'applications.view_assigned');
  v_billing := app.has_company_permission(v_company, 'billing.view', true);
  return (
    with vj as (
      select j.* from public.jobs j
      where j.company_id = v_company and app.can_view_job(j.company_id, j.id, j.created_by)
    ), va as (
      select a.* from public.applications a join vj on vj.id = a.job_id
      where v_apps and app.can_view_job_applications(a.company_id, a.job_id)
    )
    select jsonb_build_object(
      'generated_at', now(),
      'company', (select jsonb_build_object('verification_state', c.verification_state, 'account_status', c.account_status)
                  from public.companies c where c.id = v_company),
      'jobs', jsonb_build_object(
        'active', (select count(*) from vj where status = 'active'),
        'paused', (select count(*) from vj where status = 'paused'),
        'draft', (select count(*) from vj where status = 'draft'),
        'payment_pending', (select count(*) from vj where status = 'payment_pending'),
        'suspended', (select count(*) from vj where status = 'suspended'),
        'expiring_7d', (select count(*) from vj where status in ('active', 'paused') and expires_at <= now() + interval '7 days'),
        'ended_30d', (select count(*) from vj where status in ('closed', 'expired') and updated_at >= now() - interval '30 days')),
      'applications', case when v_apps then jsonb_build_object(
        'total', (select count(*) from va),
        'new_7d', (select count(*) from va where applied_at >= now() - interval '7 days'),
        'unviewed', (select count(*) from va where employer_viewed_at is null and status = 'applied'),
        'shortlisted', (select count(*) from va where status = 'shortlisted'),
        'interview_scheduled', (select count(*) from va where status = 'interview_scheduled'),
        'selected', (select count(*) from va where status = 'selected')) end,
      'interviews_upcoming', case when v_apps then (
        select count(*) from public.interviews i join va on va.id = i.application_id
        where i.status in ('scheduled', 'rescheduled') and i.starts_at >= now()) end,
      'credits', case when v_billing then (
        select coalesce(sum(pc.credits_remaining), 0) from public.post_credits pc
        where pc.company_id = v_company and pc.expires_at > now()) end,
      'expiring_jobs', coalesce((select jsonb_agg(x order by x ->> 'expires_at') from (
        select jsonb_build_object('id', vj.id, 'title', vj.title, 'status', vj.status, 'expires_at', vj.expires_at,
          'applications', case when v_apps then (select count(*) from va where va.job_id = vj.id) end) x
        from vj where vj.status in ('active', 'paused') and vj.expires_at <= now() + interval '7 days'
        order by vj.expires_at limit 5) q), '[]'::jsonb),
      'recent_applications', case when v_apps then coalesce((select jsonb_agg(x order by x ->> 'applied_at' desc) from (
        select jsonb_build_object('id', va.id, 'job_id', va.job_id, 'job_title', vj.title,
          'name', va.profile_snapshot ->> 'full_name', 'status', va.status, 'applied_at', va.applied_at,
          'viewed', va.employer_viewed_at is not null) x
        from va join vj on vj.id = va.job_id order by va.applied_at desc limit 8) q), '[]'::jsonb) end,
      'recent_job_events', coalesce((select jsonb_agg(x order by x ->> 'at' desc) from (
        select jsonb_build_object('job_id', h.job_id, 'job_title', vj.title, 'from', h.from_status, 'to', h.to_status,
          'actor_kind', h.actor_kind, 'at', h.created_at) x
        from public.job_status_history h join vj on vj.id = h.job_id
        order by h.created_at desc limit 8) q), '[]'::jsonb)
    ));
end $$;

-- =====================================================================================
-- E7 analytics (last p_days days, 7–365; analytics.view)
-- =====================================================================================
create function public.employer_analytics(p_days int default 90) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_company uuid := app.my_company_id();
  v_days int := least(greatest(coalesce(p_days, 90), 7), 365);
  v_from timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 90), 7), 365));
  v_views_since timestamptz;
  v_apps boolean;
  v_billing boolean;
begin
  if v_company is null then
    return null;
  end if;
  -- Owner and HR Admin (analytics.view); readable while the company is suspended.
  if not app.has_company_permission(v_company, 'analytics.view', true) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  select (value #>> '{}')::timestamptz into v_views_since from public.app_settings where key = 'analytics.job_views_since';
  v_apps := app.has_company_permission(v_company, 'applications.view_all')
         or app.has_company_permission(v_company, 'applications.view_assigned');
  v_billing := app.has_company_permission(v_company, 'billing.view', true);
  return (
    with vj as (
      select j.* from public.jobs j
      where j.company_id = v_company and app.can_view_job(j.company_id, j.id, j.created_by)
        and j.published_at is not null
        and (j.published_at >= v_from or j.expires_at >= v_from or j.status in ('active', 'paused'))
    ), va as (
      select a.*,
        app.application_reached(a.id, a.status, array['shortlisted', 'contacted', 'interview_scheduled', 'selected']) shortlisted,
        app.application_reached(a.id, a.status, array['contacted', 'interview_scheduled', 'selected']) contacted,
        (app.application_reached(a.id, a.status, array['interview_scheduled', 'selected'])
          or exists (select 1 from public.interviews i where i.application_id = a.id)) interviewed,
        app.application_reached(a.id, a.status, array['selected']) selected
      from public.applications a join vj on vj.id = a.job_id
      where v_apps and app.can_view_job_applications(a.company_id, a.job_id)
    ), per_job as (
      select vj.id, vj.title, vj.status, vj.published_at, vj.expires_at,
        case when v_views_since is null then null
             else coalesce((select sum(s.views) from public.job_daily_stats s where s.job_id = vj.id), 0) end views,
        case when v_views_since is null then null
             else coalesce((select sum(s.apply_starts) from public.job_daily_stats s where s.job_id = vj.id), 0) end apply_starts,
        v_views_since is not null and vj.published_at < v_views_since views_partial,
        (select count(*) from va where va.job_id = vj.id) applications,
        (select extract(epoch from (min(va.applied_at) - vj.published_at)) / 3600.0 from va where va.job_id = vj.id) first_hours,
        (select count(*) from va where va.job_id = vj.id and va.shortlisted) shortlisted,
        (select count(*) from va where va.job_id = vj.id and va.interviewed) interviewed,
        (select count(*) from va where va.job_id = vj.id and va.selected) selected
      from vj
    )
    select jsonb_build_object(
      'generated_at', now(),
      'days', v_days,
      'from', v_from,
      'views_since', v_views_since,
      'applications_visible', v_apps,
      'jobs', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'status', p.status,
          'published_at', p.published_at, 'expires_at', p.expires_at, 'views', p.views, 'views_partial', p.views_partial,
          'apply_starts', p.apply_starts,
          'applications', case when v_apps then p.applications end,
          'first_application_hours', case when v_apps then round(p.first_hours::numeric, 1) end,
          'shortlisted', case when v_apps then p.shortlisted end,
          'interviewed', case when v_apps then p.interviewed end,
          'selected', case when v_apps then p.selected end) order by p.published_at desc)
        from per_job p), '[]'::jsonb),
      'funnel', case when v_apps then jsonb_build_object(
        'views', (select sum(views) from per_job),
        'applied', (select count(*) from va),
        'shortlisted', (select count(*) from va where shortlisted),
        'contacted', (select count(*) from va where contacted),
        'interviewed', (select count(*) from va where interviewed),
        'selected', (select count(*) from va where selected)) end,
      'time_to_first_application', case when v_apps then jsonb_build_object(
        'average_hours', (select round(avg(first_hours)::numeric, 1) from per_job where first_hours is not null),
        'median_hours', (select round((percentile_cont(0.5) within group (order by first_hours))::numeric, 1)
                         from per_job where first_hours is not null),
        'jobs_with_applications', (select count(*) from per_job where applications > 0),
        'jobs_without', (select count(*) from per_job where applications = 0)) end,
      'posting', coalesce((select jsonb_agg(jsonb_build_object('month', m.mon, 'published', m.n) order by m.mon)
        from (
          select to_char(date_trunc('month', gs), 'YYYY-MM') as mon,
            (select count(*) from public.job_publications p
             join public.jobs j on j.id = p.job_id
             where p.company_id = v_company and app.can_view_job(j.company_id, j.id, j.created_by)
               and date_trunc('month', p.published_at at time zone 'Asia/Kolkata') = date_trunc('month', gs)) n
          from generate_series(date_trunc('month', (now() at time zone 'Asia/Kolkata')) - interval '5 months',
                               date_trunc('month', (now() at time zone 'Asia/Kolkata')), interval '1 month') gs
        ) m), '[]'::jsonb),
      'spending', case when v_billing then (
        select jsonb_build_object(
          'paid_orders', count(*) filter (where o.paid_at >= v_from),
          'paid_paise', coalesce(sum(o.total_paise) filter (where o.paid_at >= v_from), 0),
          'refunded_paise', (select coalesce(sum(r.amount_paise), 0) from public.refunds r join public.orders o2 on o2.id = r.order_id
                             where o2.company_id = v_company and r.status = 'processed' and r.processed_at >= v_from),
          'paid_orders_all_time', count(*),
          'paid_paise_all_time', coalesce(sum(o.total_paise), 0),
          'purchase_months', count(distinct date_trunc('month', o.paid_at at time zone 'Asia/Kolkata')),
          'repeat_purchaser', count(*) > 1,
          'first_paid_at', min(o.paid_at),
          'last_paid_at', max(o.paid_at),
          'bundles', (select count(*) from public.order_items oi join public.orders o3 on o3.id = oi.order_id
                      where o3.company_id = v_company and o3.paid_at is not null and oi.package_snapshot ->> 'kind' = 'bundle'),
          'featured', (select count(*) from public.order_items oi join public.orders o3 on o3.id = oi.order_id
                       where o3.company_id = v_company and o3.paid_at is not null and oi.package_snapshot ->> 'kind' = 'featured_addon'))
        from public.orders o where o.company_id = v_company and o.paid_at is not null) end
    ));
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.count_job_event(), app.application_reached(uuid, public.application_status, text[])
  from public, anon, authenticated;
revoke execute on function public.employer_dashboard(), public.employer_analytics(int) from public, anon;
grant execute on function public.employer_dashboard(), public.employer_analytics(int) to authenticated;
