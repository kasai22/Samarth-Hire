-- Release candidate Phase 1: admin operations (D-107, D-109, D-111 … D-115).
--
-- The single Admin (aal2, active, app.has_permission) gets the operational back office: dashboard
-- metrics, employer directory and verification, candidate lookup and suspension, job moderation and
-- the report queue, privacy / data requests with controlled erasure, orders and payment exceptions,
-- refunds (single-Admin approval, D-81 as amended by D-109), a read-only audit viewer and the two
-- operator-editable settings (policy links, support contact).
--
-- Every write is a SECURITY DEFINER RPC that re-checks the permission, validates a reason, records a
-- moderation action or history row where one exists, writes app.write_audit and returns
-- {ok:false, error} for user errors instead of raising. Nothing here deletes audit or history rows.

-- ---------------- helpers ----------------
create function app.require_admin(p_permission text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission(p_permission) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return auth.uid();
end $$;

/** ILIKE pattern for a user-typed search term (wildcards escaped), or null for an empty term. */
create function app.search_pattern(p text) returns text
language sql immutable set search_path = '' as $$
  select case when nullif(btrim(coalesce(p, '')), '') is null then null
              else '%' || replace(replace(replace(btrim(p), '\', '\\'), '%', '\%'), '_', '\_') || '%' end
$$;

/** +91 98•••••321 style mask for lists (full numbers only on a logged detail view). */
create function app.mask_mobile(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p is null then null else left(p, 5) || repeat('•', greatest(length(p) - 8, 0)) || right(p, 3) end
$$;

create function app.mask_email(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p is null or position('@' in p) = 0 then p
              else left(p, 1) || '•••@' || split_part(p, '@', 2) end
$$;

/** Validation result for a missing or too short reason. */
create function app.reason_error(p_reason text, p_min int default 5) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when length(btrim(coalesce(p_reason, ''))) < p_min
      then jsonb_build_object('ok', false, 'error', 'validation', 'fields', jsonb_build_object('reason', 'required'))
    when length(p_reason) > 1000
      then jsonb_build_object('ok', false, 'error', 'validation', 'fields', jsonb_build_object('reason', 'too_long'))
  end
$$;

/**
 * Inbox notification (portal) and email outbox row for every active member of a company whose role
 * holds p_permission. Email rows wait for the dispatcher and a real provider (D-83).
 */
create function app.notify_company(
  p_company uuid, p_permission text, p_type text, p_params jsonb, p_link text, p_dedupe text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, type, title_key, body_key, params, link, dedupe_key)
  select cm.user_id, p_type, 'notifications.' || p_type || '.title', 'notifications.' || p_type || '.body',
         coalesce(p_params, '{}'::jsonb), p_link, p_dedupe || ':' || cm.user_id
  from public.company_members cm
  join public.company_role_permissions rp on rp.member_role = cm.member_role and rp.permission = p_permission
  where cm.company_id = p_company and cm.status = 'active'
  on conflict (dedupe_key) do nothing;
  insert into public.notification_outbox (channel, recipient_user_id, template, params, dedupe_key)
  select 'email', cm.user_id, p_type, coalesce(p_params, '{}'::jsonb) || jsonb_build_object('link', p_link),
         'email:' || p_dedupe || ':' || cm.user_id
  from public.company_members cm
  join public.company_role_permissions rp on rp.member_role = cm.member_role and rp.permission = p_permission
  where cm.company_id = p_company and cm.status = 'active'
  on conflict (dedupe_key) do nothing;
end $$;

-- ---------------- internal notes (append-only) ----------------
create table public.moderation_notes (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('job', 'company', 'candidate', 'employer', 'report', 'order', 'data_request')),
  target_id uuid not null,
  admin_id uuid not null references public.profiles (user_id),
  note text not null check (length(btrim(note)) between 2 and 2000),
  created_at timestamptz not null default now()
);
create index moderation_notes_target_idx on public.moderation_notes (target_type, target_id, created_at);
create trigger moderation_notes_append_only before update or delete on public.moderation_notes
  for each row execute function app.forbid_mutation();
alter table public.moderation_notes enable row level security;
grant all on public.moderation_notes to service_role;

create function app.notes_json(p_type text, p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'note', n.note, 'at', n.created_at,
    'by', coalesce(au.full_name, 'Admin')) order by n.created_at desc), '[]'::jsonb)
  from public.moderation_notes n left join public.admin_users au on au.user_id = n.admin_id
  where n.target_type = p_type and n.target_id = p_id
$$;

create function app.moderation_json(p_type text[], p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'action', m.action, 'reason', m.reason_code,
    'note', m.note, 'report_id', m.report_id, 'at', m.created_at, 'by', coalesce(au.full_name, 'Admin'))
    order by m.created_at desc), '[]'::jsonb)
  from public.moderation_actions m left join public.admin_users au on au.user_id = m.admin_id
  where m.target_type = any (p_type) and m.target_id = p_id
$$;

/** Adds an internal note to a job, company, candidate, employer, report, order or data request. */
create function public.admin_add_note(p_target_type text, p_target_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid;
  v_id uuid;
  v_perm text := case p_target_type
    when 'job' then 'jobs.moderate' when 'report' then 'reports.manage'
    when 'company' then 'employers.manage' when 'employer' then 'employers.manage'
    when 'candidate' then 'candidates.manage' when 'order' then 'payments.read'
    when 'data_request' then 'data_requests.manage' end;
begin
  if v_perm is null then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"target":"invalid"}'::jsonb);
  end if;
  v_uid := app.require_admin(v_perm);
  if length(btrim(coalesce(p_note, ''))) < 2 or length(p_note) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"note":"required"}'::jsonb);
  end if;
  insert into public.moderation_notes (target_type, target_id, admin_id, note)
  values (p_target_type, p_target_id, v_uid, btrim(p_note)) returning id into v_id;
  perform app.write_audit('admin.note_added', p_target_type, p_target_id::text, null, jsonb_build_object('note_id', v_id));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- =====================================================================================
-- 5.1 Executive dashboard (dashboard.view) — every figure is a live count.
-- =====================================================================================
create function public.admin_dashboard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_month timestamptz := date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  perform app.require_admin('dashboard.view');
  return jsonb_build_object(
    'generated_at', now(),
    'month_start', v_month,
    'people', jsonb_build_object(
      'employees_registered', (select count(*) from public.profiles where role = 'candidate' and account_status <> 'deleted'),
      'candidates_active', (select count(*) from public.profiles p join public.candidate_profiles cp on cp.user_id = p.user_id
                            where p.account_status = 'active' and cp.completed_at is not null),
      'candidates_suspended', (select count(*) from public.profiles where role = 'candidate' and account_status = 'suspended'),
      'employer_logins', (select count(*) from public.profiles where role = 'employer' and account_status <> 'deleted'),
      'employers_registered', (select count(*) from public.companies),
      'employers_verified', (select count(*) from public.companies where verification_state = 'verified'),
      'employers_suspended', (select count(*) from public.companies where account_status = 'suspended')),
    'jobs', jsonb_build_object(
      'active', (select count(*) from public.jobs where status = 'active' and expires_at > now()),
      'paused', (select count(*) from public.jobs where status = 'paused'),
      'expired', (select count(*) from public.jobs where status = 'expired'),
      'suspended', (select count(*) from public.jobs where status = 'suspended'),
      'posts_this_month', (select count(*) from public.job_publications where published_at >= v_month),
      'applications_total', (select count(*) from public.applications),
      'applications_this_month', (select count(*) from public.applications where applied_at >= v_month)),
    'money', jsonb_build_object(
      'orders_paid', (select count(*) from public.orders where paid_at is not null),
      'revenue_paise', (select coalesce(sum(total_paise), 0) from public.orders where paid_at is not null),
      'revenue_month_paise', (select coalesce(sum(total_paise), 0) from public.orders where paid_at >= v_month),
      'refunded_paise', (select coalesce(sum(amount_paise), 0) from public.refunds where status = 'processed'),
      'refunds_open', (select count(*) from public.refunds where status in ('requested', 'processing')),
      'payouts_pending', (select count(*) from public.payout_requests where status in ('requested', 'approved')),
      'payouts_pending_rupees', (select coalesce(sum(amount), 0) from public.payout_requests where status in ('requested', 'approved'))),
    'queues', jsonb_build_object(
      'verification', (select count(*) from public.companies where verification_state in ('pending', 'under_review')),
      'reports_open', (select count(*) from public.reports where status in ('open', 'investigating', 'escalated')),
      'job_edits', (select count(*) from public.job_revisions where status = 'pending'),
      'payment_exceptions', (select count(*) from public.orders where exception_state <> 'none'),
      'refunds', (select count(*) from public.refunds where status in ('requested', 'processing', 'failed')),
      'payouts', (select count(*) from public.payout_requests where status in ('requested', 'approved')),
      'deletion_requests', (select count(*) from public.data_requests where type = 'deletion' and status in ('open', 'in_progress')),
      'data_requests', (select count(*) from public.data_requests where status in ('open', 'in_progress')),
      'data_requests_overdue', (select count(*) from public.data_requests where status in ('open', 'in_progress') and due_at < now())));
end $$;

-- =====================================================================================
-- 5.2 / 5.4 Employers: directory, detail, verification, suspension (employers.*)
-- =====================================================================================
create function public.admin_companies(
  p_query text default null, p_verification text default null, p_status text default null,
  p_sector uuid default null, p_limit int default 50, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_like text := app.search_pattern(p_query);
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform app.require_admin('employers.read');
  return (
    with base as (
      select c.* from public.companies c
      where (v_like is null or c.name ilike v_like or c.legal_name ilike v_like or c.contact_email ilike v_like
             or c.registration_number ilike v_like)
        and (p_verification is null or p_verification = '' or c.verification_state::text = p_verification
             or (p_verification = 'queue' and c.verification_state in ('pending', 'under_review')))
        and (p_status is null or p_status = '' or c.account_status::text = p_status)
        and (p_sector is null or c.sector_id = p_sector)
    )
    select jsonb_build_object(
      'total', (select count(*) from base),
      'items', coalesce((select jsonb_agg(x order by x ->> 'sort' desc) from (
        select jsonb_build_object(
          'id', b.id, 'name', b.name, 'sector', s.label_en, 'verification_state', b.verification_state,
          'account_status', b.account_status, 'created_at', b.created_at,
          'verification_submitted_at', b.verification_submitted_at,
          'active_jobs', (select count(*) from public.jobs j where j.company_id = b.id and j.status = 'active'),
          'members', (select count(*) from public.company_members m where m.company_id = b.id and m.status = 'active'),
          'sort', coalesce(b.verification_submitted_at, b.created_at)) x
        from base b join public.sectors s on s.id = b.sector_id
        order by coalesce(b.verification_submitted_at, b.created_at) desc
        limit v_limit offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)));
end $$;

create function public.admin_company(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin('employers.read');
  if not exists (select 1 from public.companies where id = p_company) then
    return null;
  end if;
  return jsonb_build_object(
    'company', app.company_json(p_company) || (
      select jsonb_build_object('sector', s.label_en, 'locality', l.name_en, 'verification_note', c.verification_note,
        'verified_by_name', (select au.full_name from public.admin_users au where au.user_id = c.verified_by),
        'profile_completed_at', c.profile_completed_at)
      from public.companies c join public.sectors s on s.id = c.sector_id join public.localities l on l.id = c.locality_id
      where c.id = p_company),
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', cm.user_id, 'full_name', ep.full_name, 'email', u.email, 'role', cm.member_role,
        'status', cm.status, 'mobile_verified', ep.mobile_verified_at is not null,
        'email_verified', u.email_confirmed_at is not null, 'account_status', p.account_status,
        'last_sign_in_at', u.last_sign_in_at) order by cm.member_role = 'owner' desc, ep.full_name)
      from public.company_members cm
      join public.profiles p on p.user_id = cm.user_id
      left join public.employer_profiles ep on ep.user_id = cm.user_id
      left join auth.users u on u.id = cm.user_id
      where cm.company_id = p_company), '[]'::jsonb),
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'title', j.title, 'status', j.status,
        'published_at', j.published_at, 'expires_at', j.expires_at,
        'applications', (select count(*) from public.applications a where a.job_id = j.id)) order by j.created_at desc)
      from (select * from public.jobs where company_id = p_company order by created_at desc limit 50) j), '[]'::jsonb),
    'job_counts', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.jobs
                   where company_id = p_company group by status) q),
    'verification_history', coalesce((select jsonb_agg(jsonb_build_object('from', e.from_state, 'to', e.to_state,
        'note', e.note, 'actor_kind', e.actor_kind, 'at', e.created_at) order by e.created_at desc)
      from public.company_verification_events e where e.company_id = p_company), '[]'::jsonb),
    'orders', jsonb_build_object(
      'paid', (select count(*) from public.orders o where o.company_id = p_company and o.paid_at is not null),
      'paid_paise', (select coalesce(sum(total_paise), 0) from public.orders o where o.company_id = p_company and o.paid_at is not null),
      'credits', app.company_credit_balance(p_company)),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'target_type', r.target_type,
        'reason_code', r.reason_code, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
      from public.reports r
      where (r.target_type = 'company' and r.target_id = p_company)
         or (r.target_type = 'job' and r.target_id in (select id from public.jobs where company_id = p_company))), '[]'::jsonb),
    'moderation', app.moderation_json(array['company', 'employer'], p_company),
    'notes', app.notes_json('company', p_company),
    'can_manage', app.has_permission('employers.manage'));
end $$;

/**
 * Verification decision (employers.manage): start_review (Submitted → Under review), verify, reject
 * (also revokes a verified badge) or request_info. Reject and request_info need a reason (sent to the
 * company). Only 'verified' gives candidates the verified badge (public_jobs.company_verified).
 */
create function public.admin_set_company_verification(p_company uuid, p_decision text, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('employers.manage');
  v_c public.companies;
  v_to public.verification_state;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if coalesce(p_decision, '') not in ('start_review', 'verify', 'reject', 'request_info') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"decision":"invalid"}'::jsonb);
  end if;
  if p_decision in ('reject', 'request_info') and app.reason_error(v_reason) is not null then
    return app.reason_error(v_reason);
  end if;
  if length(coalesce(v_reason, '')) > 1000 then
    return app.reason_error(v_reason);
  end if;
  select * into v_c from public.companies where id = p_company for update;
  if v_c.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_to := case p_decision when 'start_review' then 'under_review' when 'verify' then 'verified'
                          when 'reject' then 'rejected' else 'info_requested' end::public.verification_state;
  if not (
    (p_decision = 'start_review' and v_c.verification_state = 'pending')
    or (p_decision in ('verify', 'request_info') and v_c.verification_state in ('pending', 'under_review'))
    or (p_decision = 'reject' and v_c.verification_state in ('pending', 'under_review', 'verified'))
  ) then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_c.verification_state);
  end if;

  perform set_config('samarth.actor_kind', 'admin', true);
  perform set_config('samarth.note', coalesce(v_reason, ''), true);
  update public.companies
  set verification_state = v_to,
      verified_at = case when v_to = 'verified' then now() else null end,
      verified_by = case when v_to = 'verified' then v_uid else null end,
      verification_note = case when v_to in ('rejected', 'info_requested') then v_reason else verification_note end
  where id = p_company;
  perform set_config('samarth.note', '', true);
  perform set_config('samarth.actor_kind', '', true);
  perform app.write_audit('company.verification_' || p_decision, 'companies', p_company::text,
    jsonb_build_object('verification_state', v_c.verification_state),
    jsonb_build_object('verification_state', v_to, 'reason', v_reason));
  if p_decision <> 'start_review' then
    perform app.notify_company(p_company, 'company.manage',
      case p_decision when 'verify' then 'company_verified' when 'reject' then 'company_verification_rejected'
                      else 'company_info_requested' end,
      jsonb_build_object('company_name', v_c.name, 'reason', v_reason), '/company',
      'verification:' || p_company || ':' || p_decision || ':' || extract(epoch from now())::bigint);
  end if;
  return jsonb_build_object('ok', true, 'state', v_to);
end $$;

/**
 * Suspends or reactivates a company (employers.manage, reason required). Suspension hides every live
 * job (status 'suspended'), and through app.has_company_permission immediately blocks posting,
 * payments, team changes and applicant access for every member (D-50, D-92). Reactivation restores
 * the company only; hidden jobs are reinstated one by one (admin_moderate_job).
 */
create function public.admin_set_company_status(p_company uuid, p_action text, p_reason text, p_report uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('employers.manage');
  v_c public.companies;
  v_hidden int := 0;
  v_job record;
begin
  if coalesce(p_action, '') not in ('suspend', 'reactivate') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"action":"invalid"}'::jsonb);
  end if;
  if app.reason_error(p_reason) is not null then
    return app.reason_error(p_reason);
  end if;
  select * into v_c from public.companies where id = p_company for update;
  if v_c.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if (p_action = 'suspend' and v_c.account_status <> 'active')
     or (p_action = 'reactivate' and v_c.account_status <> 'suspended') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_c.account_status);
  end if;

  update public.companies
  set account_status = case when p_action = 'suspend' then 'suspended' else 'active' end::public.account_status,
      status_reason = case when p_action = 'suspend' then btrim(p_reason) else null end
  where id = p_company;

  if p_action = 'suspend' then
    perform set_config('samarth.actor_kind', 'admin', true);
    perform set_config('samarth.reason_code', 'company_suspended', true);
    perform set_config('samarth.note', btrim(p_reason), true);
    for v_job in select id from public.jobs where company_id = p_company and status in ('active', 'paused') for update loop
      update public.jobs set status = 'suspended', moderation_reason = 'company_suspended' where id = v_job.id;
      v_hidden := v_hidden + 1;
    end loop;
    perform set_config('samarth.actor_kind', '', true);
    perform set_config('samarth.reason_code', '', true);
    perform set_config('samarth.note', '', true);
  end if;

  insert into public.moderation_actions (admin_id, target_type, target_id, action, reason_code, note, report_id)
  values (v_uid, 'company', p_company, case when p_action = 'suspend' then 'suspend' else 'reactivate' end::public.moderation_action_kind,
          case when p_action = 'suspend' then 'policy_violation' else 'reinstated' end, btrim(p_reason), p_report);
  perform app.write_audit('company.' || p_action, 'companies', p_company::text,
    jsonb_build_object('account_status', v_c.account_status),
    jsonb_build_object('account_status', case when p_action = 'suspend' then 'suspended' else 'active' end,
                       'reason', btrim(p_reason), 'jobs_hidden', v_hidden, 'report_id', p_report));
  perform app.notify_company(p_company, 'company.view',
    case when p_action = 'suspend' then 'company_suspended' else 'company_reactivated' end,
    jsonb_build_object('company_name', v_c.name), '/dashboard',
    'company_status:' || p_company || ':' || p_action || ':' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true, 'jobs_hidden', v_hidden);
end $$;

-- =====================================================================================
-- 5.3 Candidates and individual accounts (candidates.*)
-- =====================================================================================
create function public.admin_candidates(
  p_query text default null, p_status text default null, p_limit int default 50, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_like text := app.search_pattern(p_query);
  v_digits text := nullif(regexp_replace(coalesce(p_query, ''), '[^0-9]', '', 'g'), '');
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform app.require_admin('candidates.read');
  return (
    with base as (
      select p.user_id, p.account_status, p.created_at, cp.full_name, cp.mobile_e164, cp.completed_at, cp.locality_id
      from public.profiles p join public.candidate_profiles cp on cp.user_id = p.user_id
      where p.role = 'candidate'
        and (p_status is null or p_status = '' or p.account_status::text = p_status)
        and (v_like is null or cp.full_name ilike v_like
             or (v_digits is not null and length(v_digits) >= 4 and cp.mobile_e164 like '%' || v_digits || '%'))
    )
    select jsonb_build_object(
      'total', (select count(*) from base),
      'items', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('user_id', b.user_id, 'full_name', b.full_name, 'mobile', app.mask_mobile(b.mobile_e164),
          'account_status', b.account_status, 'created_at', b.created_at, 'profile_complete', b.completed_at is not null,
          'locality', l.name_en,
          'applications', (select count(*) from public.applications a where a.candidate_id = b.user_id),
          'reports_against', (select count(*) from public.reports r where r.target_type = 'candidate' and r.target_id = b.user_id)) x
        from base b left join public.localities l on l.id = b.locality_id
        order by b.created_at desc
        limit v_limit offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)));
end $$;

/** One candidate (candidates.read). The view is recorded in the data-access log (PRD §13). */
create function public.admin_candidate(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('candidates.read');
  v_p public.profiles;
  v_cp public.candidate_profiles;
begin
  select * into v_p from public.profiles where user_id = p_user and role = 'candidate';
  if v_p.user_id is null then
    return null;
  end if;
  select * into v_cp from public.candidate_profiles where user_id = p_user;
  insert into audit.data_access_log (actor_id, subject_candidate_id, access_kind) values (v_uid, p_user, 'admin_profile_view');
  return jsonb_build_object(
    'account', jsonb_build_object('user_id', p_user, 'account_status', v_p.account_status, 'status_reason', v_p.status_reason,
      'status_changed_at', v_p.status_changed_at, 'created_at', v_p.created_at, 'language', v_p.preferred_language,
      'last_sign_in_at', (select u.last_sign_in_at from auth.users u where u.id = p_user)),
    'profile', jsonb_build_object('full_name', v_cp.full_name, 'mobile', v_cp.mobile_e164,
      'locality', (select l.name_en from public.localities l where l.id = v_cp.locality_id), 'pincode', v_cp.pincode,
      'education_code', v_cp.education_code, 'experience_code', v_cp.experience_code, 'skill_codes', v_cp.skill_codes,
      'preferred_role', v_cp.preferred_role, 'completed_at', v_cp.completed_at, 'updated_at', v_cp.updated_at),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.original_name, 'status', f.status,
        'size_bytes', f.size_bytes, 'created_at', f.created_at) order by f.created_at desc)
      from public.candidate_files f where f.candidate_id = p_user and f.status <> 'deleted'), '[]'::jsonb),
    'applications', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'job_id', a.job_id, 'job_title', j.title,
        'company', c.name, 'status', a.status, 'applied_at', a.applied_at) order by a.applied_at desc)
      from public.applications a join public.jobs j on j.id = a.job_id join public.companies c on c.id = a.company_id
      where a.candidate_id = p_user), '[]'::jsonb),
    'reports_filed', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'target_type', r.target_type,
        'reason_code', r.reason_code, 'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
      from public.reports r where r.reporter_user_id = p_user), '[]'::jsonb),
    'reports_against', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reason_code', r.reason_code,
        'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
      from public.reports r where r.target_type = 'candidate' and r.target_id = p_user), '[]'::jsonb),
    'referral_flags', (select count(*) from public.referral_flags rf where rf.referrer_id = p_user),
    'data_requests', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'type', d.type, 'status', d.status,
        'created_at', d.created_at) order by d.created_at desc)
      from public.data_requests d where d.user_id = p_user), '[]'::jsonb),
    'moderation', app.moderation_json(array['candidate'], p_user),
    'notes', app.notes_json('candidate', p_user),
    'can_manage', app.has_permission('candidates.manage'));
end $$;

/**
 * Suspends or reactivates a candidate or an individual employer login (candidates.manage for
 * candidates, employers.manage for employer logins; reason required). A suspended account fails
 * app.is_active_user / can_browse_jobs / has_company_permission at once, so every RPC and RLS read
 * refuses it on the next request. Admin accounts are never changed here.
 */
create function public.admin_set_account_status(p_user uuid, p_action text, p_reason text, p_report uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_p public.profiles;
begin
  if coalesce(p_action, '') not in ('suspend', 'reactivate') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"action":"invalid"}'::jsonb);
  end if;
  select * into v_p from public.profiles where user_id = p_user for update;
  if v_p.user_id is null or v_p.role = 'admin' then
    perform app.require_admin('candidates.manage');
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  perform app.require_admin(case when v_p.role = 'candidate' then 'candidates.manage' else 'employers.manage' end);
  if app.reason_error(p_reason) is not null then
    return app.reason_error(p_reason);
  end if;
  if (p_action = 'suspend' and v_p.account_status <> 'active')
     or (p_action = 'reactivate' and v_p.account_status <> 'suspended') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_p.account_status);
  end if;
  update public.profiles
  set account_status = case when p_action = 'suspend' then 'suspended' else 'active' end::public.account_status,
      status_reason = btrim(p_reason), status_changed_by = v_uid, status_changed_at = now()
  where user_id = p_user;
  insert into public.moderation_actions (admin_id, target_type, target_id, action, reason_code, note, report_id)
  values (v_uid, v_p.role::text, p_user, case when p_action = 'suspend' then 'suspend' else 'reactivate' end::public.moderation_action_kind,
          case when p_action = 'suspend' then 'policy_violation' else 'reinstated' end, btrim(p_reason), p_report);
  perform app.write_audit('account.' || p_action, 'profiles', p_user::text,
    jsonb_build_object('account_status', v_p.account_status),
    jsonb_build_object('account_status', case when p_action = 'suspend' then 'suspended' else 'active' end,
                       'role', v_p.role, 'reason', btrim(p_reason), 'report_id', p_report));
  if p_action = 'suspend' then
    -- Stop pushes to a suspended device; the account sees the suspension on its next request.
    delete from public.notification_outbox where recipient_user_id = p_user and status = 'queued';
  end if;
  return jsonb_build_object('ok', true);
end $$;

/**
 * Admin CV access (candidates.read, reason required). Returns the private storage path for the
 * server to sign a 60-second link, and records the access with its reason (audit + data-access log).
 */
create function public.admin_cv_access(p_file uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('candidates.read');
  v_f public.candidate_files;
begin
  if app.reason_error(p_reason, 10) is not null then
    return app.reason_error(p_reason, 10);
  end if;
  if not app.rate_limit('admin_cv', v_uid::text, 60, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  select * into v_f from public.candidate_files where id = p_file and status in ('active', 'replaced');
  if v_f.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  insert into audit.data_access_log (actor_id, subject_candidate_id, access_kind)
  values (v_uid, v_f.candidate_id, 'cv_signed_url');
  perform app.write_audit('admin.cv_access', 'candidate_files', v_f.id::text, null,
    jsonb_build_object('candidate_id', v_f.candidate_id, 'reason', btrim(p_reason)));
  return jsonb_build_object('ok', true, 'path', v_f.storage_path, 'name', v_f.original_name, 'candidate_id', v_f.candidate_id);
end $$;

-- =====================================================================================
-- 5.5 / 5.6 Jobs and the report queue (jobs.*, reports.manage)
-- =====================================================================================
create function public.admin_jobs(
  p_query text default null, p_status text default null, p_reported boolean default false,
  p_limit int default 50, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_like text := app.search_pattern(p_query);
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform app.require_admin('jobs.read');
  return (
    with base as (
      select j.*, c.name company_name,
        (select count(*) from public.reports r where r.target_type = 'job' and r.target_id = j.id
           and r.status in ('open', 'investigating', 'escalated')) open_reports
      from public.jobs j join public.companies c on c.id = j.company_id
      where j.status <> 'draft'
        and (v_like is null or j.title ilike v_like or c.name ilike v_like)
        and (p_status is null or p_status = '' or j.status::text = p_status)
    )
    select jsonb_build_object(
      'total', (select count(*) from base where not coalesce(p_reported, false) or open_reports > 0),
      'items', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', b.id, 'title', b.title, 'company_id', b.company_id, 'company_name', b.company_name,
          'status', b.status, 'published_at', b.published_at, 'expires_at', b.expires_at, 'open_reports', b.open_reports,
          'applications', (select count(*) from public.applications a where a.job_id = b.id)) x
        from base b where not coalesce(p_reported, false) or b.open_reports > 0
        order by b.open_reports desc, coalesce(b.published_at, b.created_at) desc
        limit v_limit offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)));
end $$;

create function public.admin_job(p_job uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_j public.jobs;
begin
  perform app.require_admin('jobs.read');
  select * into v_j from public.jobs where id = p_job;
  if v_j.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'job', app.job_json(v_j) || jsonb_build_object('moderation_reason', v_j.moderation_reason,
      'sector', (select s.label_en from public.sectors s where s.id = v_j.sector_id),
      'category', (select jc.label_en from public.job_categories jc where jc.id = v_j.category_id)),
    'company', (select jsonb_build_object('id', c.id, 'name', c.name, 'verification_state', c.verification_state,
                 'account_status', c.account_status) from public.companies c where c.id = v_j.company_id),
    'status_history', coalesce((select jsonb_agg(jsonb_build_object('from', h.from_status, 'to', h.to_status,
        'actor_kind', h.actor_kind, 'reason_code', h.reason_code, 'note', h.note, 'at', h.created_at) order by h.created_at desc)
      from public.job_status_history h where h.job_id = p_job), '[]'::jsonb),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reason_code', r.reason_code,
        'description', r.description, 'status', r.status, 'reporter_role', r.reporter_role, 'created_at', r.created_at)
        order by r.created_at desc)
      from public.reports r where r.target_type = 'job' and r.target_id = p_job), '[]'::jsonb),
    'applications', (select count(*) from public.applications a where a.job_id = p_job),
    'revisions_open', (select count(*) from public.job_revisions jr where jr.job_id = p_job and jr.status in ('pending', 'clarification_requested')),
    'moderation', app.moderation_json(array['job'], p_job),
    'notes', app.notes_json('job', p_job),
    'can_moderate', app.has_permission('jobs.moderate'));
end $$;

/**
 * Job moderation (jobs.moderate, reason code + note): suspend (hide, reversible), remove (terminal)
 * or reinstate (suspended → active, only while the company is active and the listing unexpired).
 * Optionally resolves the report that led to it. The company's job managers are notified.
 */
create function public.admin_moderate_job(
  p_job uuid, p_action text, p_reason_code text, p_note text, p_report uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('jobs.moderate');
  v_j public.jobs;
  v_to public.job_status;
  v_company_active boolean;
begin
  if coalesce(p_action, '') not in ('suspend', 'remove', 'reinstate') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"action":"invalid"}'::jsonb);
  end if;
  if p_action <> 'reinstate' and not app.is_taxonomy_code('moderation_reason', coalesce(p_reason_code, '')) then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"reason_code":"invalid"}'::jsonb);
  end if;
  if app.reason_error(p_note) is not null then
    return app.reason_error(p_note);
  end if;
  select * into v_j from public.jobs where id = p_job for update;
  if v_j.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select account_status = 'active' into v_company_active from public.companies where id = v_j.company_id;
  if p_action = 'suspend' and v_j.status not in ('active', 'paused') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_j.status);
  elsif p_action = 'remove' and v_j.status in ('removed', 'draft') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_j.status);
  elsif p_action = 'reinstate' then
    if v_j.status <> 'suspended' then
      return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_j.status);
    elsif not v_company_active then
      return jsonb_build_object('ok', false, 'error', 'company_suspended');
    elsif v_j.expires_at is null or v_j.expires_at <= now() then
      return jsonb_build_object('ok', false, 'error', 'expired');
    end if;
  end if;
  v_to := case p_action when 'suspend' then 'suspended' when 'remove' then 'removed' else 'active' end::public.job_status;

  perform set_config('samarth.actor_kind', 'admin', true);
  perform set_config('samarth.reason_code', coalesce(p_reason_code, 'reinstated'), true);
  perform set_config('samarth.note', btrim(p_note), true);
  update public.jobs set status = v_to,
    moderation_reason = case when p_action = 'reinstate' then null else p_reason_code end
  where id = p_job;
  perform set_config('samarth.actor_kind', '', true);
  perform set_config('samarth.reason_code', '', true);
  perform set_config('samarth.note', '', true);

  insert into public.moderation_actions (admin_id, target_type, target_id, action, reason_code, note, report_id)
  values (v_uid, 'job', p_job, case p_action when 'suspend' then 'suspend' when 'remove' then 'remove' else 'restore' end::public.moderation_action_kind,
          coalesce(p_reason_code, 'reinstated'), btrim(p_note), p_report);
  if p_report is not null and p_action <> 'reinstate' then
    update public.reports set status = 'resolved', resolution_note = btrim(p_note), resolved_by = v_uid, resolved_at = now()
    where id = p_report and target_type = 'job' and target_id = p_job and status in ('open', 'investigating', 'escalated');
  end if;
  perform app.write_audit('job.' || p_action, 'jobs', p_job::text, jsonb_build_object('status', v_j.status),
    jsonb_build_object('status', v_to, 'reason_code', p_reason_code, 'note', btrim(p_note), 'report_id', p_report));
  perform app.notify_company(v_j.company_id, 'jobs.view_all',
    'job_' || case p_action when 'suspend' then 'suspended' when 'remove' then 'removed' else 'reinstated' end,
    jsonb_build_object('job_title', v_j.title, 'job_id', p_job), '/jobs/' || p_job,
    'job_moderation:' || p_job || ':' || p_action || ':' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true, 'status', v_to);
end $$;

create function public.admin_reports(p_status text default 'open', p_limit int default 50, p_offset int default 0)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform app.require_admin('reports.manage');
  return (
    with base as (
      select r.* from public.reports r
      where case coalesce(p_status, 'open')
              when 'open' then r.status in ('open', 'investigating', 'escalated')
              when 'closed' then r.status in ('resolved', 'dismissed')
              when 'all' then true
              else r.status::text = p_status end
    )
    select jsonb_build_object(
      'total', (select count(*) from base),
      'items', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', b.id, 'target_type', b.target_type, 'target_id', b.target_id,
          'target_label', case b.target_type
            when 'job' then (select j.title from public.jobs j where j.id = b.target_id)
            when 'company' then (select c.name from public.companies c where c.id = b.target_id)
            else (select cp.full_name from public.candidate_profiles cp where cp.user_id = b.target_id) end,
          'company_name', case when b.target_type = 'job' then (select c.name from public.jobs j join public.companies c on c.id = j.company_id where j.id = b.target_id) end,
          'target_status', case when b.target_type = 'job' then (select j.status::text from public.jobs j where j.id = b.target_id) end,
          'reason_code', b.reason_code, 'status', b.status, 'reporter_role', b.reporter_role, 'created_at', b.created_at,
          'reports_on_target', (select count(*) from public.reports r2 where r2.target_type = b.target_type and r2.target_id = b.target_id)) x
        from base b order by (b.status = 'escalated') desc, b.created_at
        limit v_limit offset greatest(coalesce(p_offset, 0), 0)) q), '[]'::jsonb)));
end $$;

create function public.admin_report(p_report uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_r public.reports;
begin
  perform app.require_admin('reports.manage');
  select * into v_r from public.reports where id = p_report;
  if v_r.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'report', jsonb_build_object('id', v_r.id, 'target_type', v_r.target_type, 'target_id', v_r.target_id,
      'reason_code', v_r.reason_code, 'description', v_r.description, 'status', v_r.status,
      'reporter_role', v_r.reporter_role, 'reporter_id', v_r.reporter_user_id, 'created_at', v_r.created_at,
      'resolution_note', v_r.resolution_note, 'resolved_at', v_r.resolved_at,
      'resolved_by_name', (select au.full_name from public.admin_users au where au.user_id = v_r.resolved_by)),
    'job', case when v_r.target_type = 'job' then (
      select jsonb_build_object('id', j.id, 'title', j.title, 'status', j.status, 'description', j.description,
        'company_id', c.id, 'company_name', c.name, 'company_status', c.account_status,
        'company_verification', c.verification_state, 'published_at', j.published_at, 'expires_at', j.expires_at,
        'moderation_reason', j.moderation_reason)
      from public.jobs j join public.companies c on c.id = j.company_id where j.id = v_r.target_id) end,
    'others', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reason_code', r.reason_code, 'status', r.status,
        'description', r.description, 'created_at', r.created_at) order by r.created_at desc)
      from public.reports r where r.target_type = v_r.target_type and r.target_id = v_r.target_id and r.id <> v_r.id), '[]'::jsonb),
    'moderation', app.moderation_json(array[v_r.target_type::text], v_r.target_id),
    'notes', app.notes_json('report', p_report),
    'can_moderate', app.has_permission('jobs.moderate'));
end $$;

/** Report workflow: investigate, escalate, dismiss (note), resolve (note), reopen. */
create function public.admin_update_report(p_report uuid, p_action text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('reports.manage');
  v_r public.reports;
  v_to public.report_status;
begin
  if coalesce(p_action, '') not in ('investigate', 'escalate', 'dismiss', 'resolve', 'reopen') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"action":"invalid"}'::jsonb);
  end if;
  if p_action in ('dismiss', 'resolve', 'escalate', 'reopen') and app.reason_error(p_note) is not null then
    return app.reason_error(p_note);
  end if;
  select * into v_r from public.reports where id = p_report for update;
  if v_r.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_to := case p_action when 'investigate' then 'investigating' when 'escalate' then 'escalated'
                        when 'dismiss' then 'dismissed' when 'resolve' then 'resolved' else 'open' end::public.report_status;
  if (p_action = 'reopen' and v_r.status not in ('resolved', 'dismissed'))
     or (p_action <> 'reopen' and v_r.status in ('resolved', 'dismissed'))
     or v_r.status = v_to then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_r.status);
  end if;
  update public.reports
  set status = v_to, assigned_to = coalesce(assigned_to, v_uid),
      resolution_note = case when v_to in ('dismissed', 'resolved') then btrim(p_note) else resolution_note end,
      resolved_by = case when v_to in ('dismissed', 'resolved') then v_uid else null end,
      resolved_at = case when v_to in ('dismissed', 'resolved') then now() else null end
  where id = p_report;
  if nullif(btrim(coalesce(p_note, '')), '') is not null then
    insert into public.moderation_notes (target_type, target_id, admin_id, note)
    values ('report', p_report, v_uid, '[' || p_action || '] ' || btrim(p_note));
  end if;
  perform app.write_audit('report.' || p_action, 'reports', p_report::text,
    jsonb_build_object('status', v_r.status), jsonb_build_object('status', v_to, 'note', nullif(btrim(coalesce(p_note, '')), '')));
  return jsonb_build_object('ok', true, 'status', v_to);
end $$;

-- Admins hear about new reports (inbox), once per report.
create function app.notify_report_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_admins('reports.manage', 'admin_report_created',
    jsonb_build_object('report_id', new.id, 'target_type', new.target_type), '/reports/' || new.id,
    'report_created:' || new.id);
  return null;
end $$;
create trigger reports_notify_admins after insert on public.reports
  for each row execute function app.notify_report_created();

-- =====================================================================================
-- 5.7 Privacy and data requests (data_requests.manage)
-- =====================================================================================
alter table public.data_requests
  add column source text not null default 'app' check (source in ('app', 'admin')),
  add column identity_status text not null default 'not_checked' check (identity_status in ('not_checked', 'verified', 'failed')),
  add column identity_method text check (identity_method is null or length(identity_method) <= 200),
  add column identity_checked_by uuid references public.profiles (user_id),
  add column identity_checked_at timestamptz,
  add column resolution_note text check (resolution_note is null or length(resolution_note) <= 2000),
  add column erasure_started_at timestamptz,
  add column erasure_completed_at timestamptz,
  add column due_at timestamptz,
  add column created_by uuid references public.profiles (user_id),
  add column updated_at timestamptz not null default now();
update public.data_requests set due_at = created_at + interval '30 days' where due_at is null;
create trigger data_requests_touch before update on public.data_requests for each row execute function app.touch_updated_at();

insert into public.app_settings (key, value, is_public, description) values
  ('privacy.request_due_days', '30', false,
   'Days to complete a privacy request after it is received (placeholder pending legal review, D-45/D-113)')
on conflict (key) do nothing;

/**
 * A request made in the app comes from a session the candidate signed into with an OTP to their own
 * number, so identity is verified by that sign-in. Admin-entered requests start unchecked.
 */
create function app.data_request_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.due_at := coalesce(new.due_at, new.created_at + make_interval(days => app.setting_int('privacy.request_due_days', 30)));
  if new.source = 'app' then
    new.identity_status := 'verified';
    new.identity_method := 'Signed in with an OTP to the account mobile number';
    new.identity_checked_at := new.created_at;
  end if;
  return new;
end $$;
create trigger data_requests_defaults before insert on public.data_requests
  for each row execute function app.data_request_defaults();

-- Erased candidates have no mobile number (Supabase frees the number for a new account).
alter table public.candidate_profiles alter column mobile_e164 drop not null;

create function app.notify_data_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify_admins('data_requests.manage', 'admin_data_request',
    jsonb_build_object('request_id', new.id, 'type', new.type), '/data-requests/' || new.id, 'data_request:' || new.id);
  return null;
end $$;
create trigger data_requests_notify_admins after insert on public.data_requests
  for each row execute function app.notify_data_request();

create function app.data_request_json(d public.data_requests) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'user_id', d.user_id, 'type', d.type, 'status', d.status, 'notes', d.notes,
    'source', d.source, 'identity_status', d.identity_status, 'identity_method', d.identity_method,
    'identity_checked_at', d.identity_checked_at, 'resolution_note', d.resolution_note,
    'erasure_started_at', d.erasure_started_at, 'erasure_completed_at', d.erasure_completed_at,
    'due_at', d.due_at, 'created_at', d.created_at, 'completed_at', d.completed_at, 'updated_at', d.updated_at,
    'overdue', d.status in ('open', 'in_progress') and d.due_at < now(),
    'handled_by_name', (select au.full_name from public.admin_users au where au.user_id = d.handled_by))
$$;

create function public.admin_data_requests(p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin('data_requests.manage');
  return coalesce((select jsonb_agg(app.data_request_json(d) || jsonb_build_object(
      'subject_role', p.role, 'subject_name', coalesce(cp.full_name, ep.full_name),
      'subject_status', p.account_status) order by d.due_at, d.created_at)
    from public.data_requests d
    join public.profiles p on p.user_id = d.user_id
    left join public.candidate_profiles cp on cp.user_id = d.user_id
    left join public.employer_profiles ep on ep.user_id = d.user_id
    where case coalesce(p_status, 'open') when 'open' then d.status in ('open', 'in_progress')
               when 'closed' then d.status in ('completed', 'rejected') else true end
    limit 200), '[]'::jsonb);
end $$;

create function public.admin_data_request(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_d public.data_requests;
  v_p public.profiles;
begin
  perform app.require_admin('data_requests.manage');
  select * into v_d from public.data_requests where id = p_request;
  if v_d.id is null then
    return null;
  end if;
  select * into v_p from public.profiles where user_id = v_d.user_id;
  return jsonb_build_object(
    'request', app.data_request_json(v_d),
    'subject', jsonb_build_object('user_id', v_p.user_id, 'role', v_p.role, 'account_status', v_p.account_status,
      'created_at', v_p.created_at,
      'name', coalesce((select full_name from public.candidate_profiles where user_id = v_p.user_id),
                       (select full_name from public.employer_profiles where user_id = v_p.user_id)),
      'mobile', app.mask_mobile(coalesce((select mobile_e164 from public.candidate_profiles where user_id = v_p.user_id),
                                         (select mobile_e164 from public.employer_profiles where user_id = v_p.user_id))),
      'email', app.mask_email((select u.email from auth.users u where u.id = v_p.user_id)),
      'applications', (select count(*) from public.applications a where a.candidate_id = v_p.user_id),
      'files', (select count(*) from public.candidate_files f where f.candidate_id = v_p.user_id and f.status <> 'deleted'),
      'open_payouts', (select count(*) from public.payout_requests pr where pr.user_id = v_p.user_id and pr.status in ('requested', 'approved')),
      'company_member', exists (select 1 from public.company_members cm where cm.user_id = v_p.user_id)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'at', a.created_at, 'after', a.after) order by a.id desc)
      from audit.audit_log a where a.target_type = 'data_requests' and a.target_id = p_request::text), '[]'::jsonb),
    'notes', app.notes_json('data_request', p_request),
    'can_erase', v_d.type = 'deletion' and v_p.role = 'candidate');
end $$;

/** Records a request received outside the app (support email, letter). Identity starts unchecked. */
create function public.admin_create_data_request(p_user uuid, p_type text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('data_requests.manage');
  v_id uuid;
begin
  if coalesce(p_type, '') not in ('deletion', 'correction', 'export') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"type":"invalid"}'::jsonb);
  end if;
  if app.reason_error(p_note) is not null then
    return app.reason_error(p_note);
  end if;
  if not exists (select 1 from public.profiles where user_id = p_user and role <> 'admin' and account_status <> 'deleted') then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  insert into public.data_requests (user_id, type, notes, source, created_by)
  values (p_user, p_type::public.data_request_type, btrim(p_note), 'admin', v_uid) returning id into v_id;
  perform app.write_audit('data_request.created', 'data_requests', v_id::text, null,
    jsonb_build_object('type', p_type, 'source', 'admin'));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

/**
 * Data request workflow: start, verify_identity / identity_failed (method or reason recorded),
 * reject (reason), complete (resolution note). A deletion request can be completed only after the
 * erasure has finished (erasure_completed_at), never just because the account is blocked.
 */
create function public.admin_update_data_request(p_request uuid, p_action text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('data_requests.manage');
  v_d public.data_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if coalesce(p_action, '') not in ('start', 'verify_identity', 'identity_failed', 'reject', 'complete') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"action":"invalid"}'::jsonb);
  end if;
  if p_action <> 'start' and app.reason_error(v_note) is not null then
    return app.reason_error(v_note);
  end if;
  select * into v_d from public.data_requests where id = p_request for update;
  if v_d.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_d.status in ('completed', 'rejected') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_d.status);
  end if;
  if p_action = 'start' then
    if v_d.status <> 'open' then
      return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_d.status);
    end if;
    update public.data_requests set status = 'in_progress', handled_by = v_uid where id = p_request;
  elsif p_action in ('verify_identity', 'identity_failed') then
    update public.data_requests
    set identity_status = case when p_action = 'verify_identity' then 'verified' else 'failed' end,
        identity_method = v_note, identity_checked_by = v_uid, identity_checked_at = now(),
        handled_by = coalesce(handled_by, v_uid)
    where id = p_request;
  elsif p_action = 'reject' then
    update public.data_requests set status = 'rejected', resolution_note = v_note, handled_by = v_uid, completed_at = now()
    where id = p_request;
    if v_d.type = 'deletion' then
      -- The account stays as it is: a rejected deletion does not leave it half-closed.
      update public.profiles set account_status = 'active'
      where user_id = v_d.user_id and account_status = 'deletion_requested';
    end if;
  else
    if v_d.identity_status <> 'verified' then
      return jsonb_build_object('ok', false, 'error', 'identity_not_verified');
    end if;
    if v_d.type = 'deletion' and v_d.erasure_completed_at is null then
      return jsonb_build_object('ok', false, 'error', 'erasure_not_done');
    end if;
    update public.data_requests set status = 'completed', resolution_note = v_note, handled_by = v_uid, completed_at = now()
    where id = p_request;
  end if;
  perform app.write_audit('data_request.' || p_action, 'data_requests', p_request::text,
    jsonb_build_object('status', v_d.status, 'identity_status', v_d.identity_status),
    jsonb_build_object('action', p_action, 'note', v_note));
  return jsonb_build_object('ok', true);
end $$;

/**
 * Personal-data access (copy) for an export request (data_requests.manage, identity verified).
 * Returns every personal field Samarth holds about the person; logged as an export.
 */
create function public.admin_data_request_export(p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('data_requests.manage');
  v_d public.data_requests;
  v_u uuid;
  v_doc jsonb;
begin
  select * into v_d from public.data_requests where id = p_request;
  if v_d.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_d.identity_status <> 'verified' then
    return jsonb_build_object('ok', false, 'error', 'identity_not_verified');
  end if;
  if v_d.status not in ('open', 'in_progress') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_d.status);
  end if;
  v_u := v_d.user_id;
  v_doc := jsonb_build_object(
    'generated_at', now(), 'request_id', p_request,
    'account', (select jsonb_build_object('role', p.role, 'account_status', p.account_status, 'language', p.preferred_language,
                 'created_at', p.created_at) from public.profiles p where p.user_id = v_u),
    'sign_in', (select jsonb_build_object('email', u.email, 'phone', u.phone, 'last_sign_in_at', u.last_sign_in_at)
                from auth.users u where u.id = v_u),
    'candidate_profile', (select to_jsonb(cp) - 'user_id' from public.candidate_profiles cp where cp.user_id = v_u),
    'preferred_categories', (select coalesce(jsonb_agg(jc.label_en), '[]'::jsonb) from public.candidate_preferred_categories pc
                             join public.job_categories jc on jc.id = pc.category_id where pc.candidate_id = v_u),
    'employer_profile', (select to_jsonb(ep) - 'user_id' from public.employer_profiles ep where ep.user_id = v_u),
    'files', (select coalesce(jsonb_agg(jsonb_build_object('name', f.original_name, 'type', f.mime, 'status', f.status,
               'uploaded_at', f.created_at)), '[]'::jsonb) from public.candidate_files f where f.candidate_id = v_u),
    'applications', (select coalesce(jsonb_agg(jsonb_build_object('job', j.title, 'company', c.name, 'status', a.status,
               'applied_at', a.applied_at, 'shared_with_employer', a.profile_snapshot)), '[]'::jsonb)
               from public.applications a join public.jobs j on j.id = a.job_id join public.companies c on c.id = a.company_id
               where a.candidate_id = v_u),
    'saved_jobs', (select count(*) from public.saved_jobs s where s.candidate_id = v_u),
    'consents', (select coalesce(jsonb_agg(jsonb_build_object('purpose', c.purpose, 'version', c.version, 'granted', c.granted,
               'at', c.created_at) order by c.created_at), '[]'::jsonb) from public.consents c where c.user_id = v_u),
    'referrals', jsonb_build_object(
      'code', (select rc.code from public.referral_codes rc where rc.user_id = v_u),
      'rewards', (select coalesce(jsonb_agg(jsonb_build_object('type', rl.entry_type, 'amount', rl.amount, 'at', rl.created_at)), '[]'::jsonb)
                  from public.reward_ledger rl where rl.user_id = v_u),
      'payouts', (select coalesce(jsonb_agg(jsonb_build_object('amount', pr.amount, 'upi_id', pr.upi_id, 'status', pr.status,
                  'requested_at', pr.requested_at)), '[]'::jsonb) from public.payout_requests pr where pr.user_id = v_u)),
    'reports_filed', (select coalesce(jsonb_agg(jsonb_build_object('reason', r.reason_code, 'description', r.description,
               'status', r.status, 'at', r.created_at)), '[]'::jsonb) from public.reports r where r.reporter_user_id = v_u),
    'notifications', (select count(*) from public.notifications n where n.user_id = v_u));
  insert into audit.data_access_log (actor_id, subject_candidate_id, access_kind)
  values (v_uid, case when exists (select 1 from public.candidate_profiles where user_id = v_u) then v_u end, 'export');
  insert into public.exports (admin_id, report_type, filters, purpose, row_count, contains_personal_data)
  values (v_uid, 'data_request_access', jsonb_build_object('request_id', p_request), 'Personal data access request ' || p_request, 1, true);
  perform app.write_audit('data_request.export_generated', 'data_requests', p_request::text, null, jsonb_build_object('by', v_uid));
  update public.data_requests set status = 'in_progress', handled_by = coalesce(handled_by, v_uid) where id = p_request and status = 'open';
  return jsonb_build_object('ok', true, 'document', v_doc);
end $$;


-- Guards keep submitted data immutable; the only exception is a controlled erasure (samarth.erasure,
-- set transaction-locally inside admin_erase_candidate), which may redact the snapshot and CV link.
create or replace function app.enforce_application_rules() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_job record;
  v_erasure boolean := coalesce(app.ctx('erasure'), 'off') = 'on';
begin
  if tg_op = 'INSERT' then
    if new.status <> 'applied' then
      raise exception 'applications start as applied' using errcode = 'check_violation';
    end if;
    select j.company_id, j.status, j.expires_at into v_job from public.jobs j where j.id = new.job_id;
    if v_job.status is distinct from 'active' or v_job.expires_at <= now() then
      raise exception 'job is not accepting applications' using errcode = 'check_violation';
    end if;
    new.company_id := v_job.company_id;
    new.status_changed_at := now();
    return new;
  end if;

  if new.job_id is distinct from old.job_id or new.candidate_id is distinct from old.candidate_id
     or new.company_id is distinct from old.company_id or new.applied_at is distinct from old.applied_at
     or (not v_erasure and (new.profile_snapshot is distinct from old.profile_snapshot
                            or new.cv_file_id is distinct from old.cv_file_id)) then
    raise exception 'submitted application data cannot change' using errcode = 'insufficient_privilege';
  end if;

  if new.status is distinct from old.status
     or (new.status = 'interview_scheduled' and coalesce(app.ctx('status_change'), 'off') = 'on') then
    if coalesce(app.ctx('is_correction'), 'off') = 'on' then
      if new.status = old.status then
        raise exception 'a correction must change the status' using errcode = 'check_violation';
      end if;
      if app.ctx('note') is null then
        raise exception 'a correction requires a note' using errcode = 'check_violation';
      end if;
    elsif not exists (
      select 1 from app.application_transitions t where t.from_status = old.status and t.to_status = new.status
    ) then
      raise exception 'illegal application transition % -> %', old.status, new.status
        using errcode = 'check_violation';
    end if;
    new.status_changed_at := now();
  end if;
  return new;
end $$;

create or replace function app.enforce_payout_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id <> old.user_id or new.amount <> old.amount or new.requested_at <> old.requested_at
     or (new.upi_id <> old.upi_id and coalesce(app.ctx('erasure'), 'off') <> 'on') then
    raise exception 'payout request details cannot change' using errcode = 'insufficient_privilege';
  end if;
  if new.status <> old.status and not (
       (old.status = 'requested' and new.status in ('approved', 'rejected'))
    or (old.status = 'approved' and new.status in ('paid', 'rejected'))
  ) then
    raise exception 'illegal payout transition % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  if new.status = 'paid' and (new.paid_reference is null or new.paid_at is null) then
    raise exception 'a paid payout needs a payment reference' using errcode = 'check_violation';
  end if;
  return new;
end $$;

/**
 * Controlled erasure of a candidate for a deletion request (D-113). Needs an in-progress deletion
 * request with verified identity and no open payout. Personal fields are cleared or redacted;
 * records Samarth must keep (payments, reward ledger, consents, audit, application status history)
 * stay, keyed by an id that no longer identifies anyone. Returns the CV storage paths for the server
 * to delete, after which the server soft-deletes the sign-in (Supabase Auth) and calls
 * admin_finish_erasure. Append-only tables are never modified.
 */
create function public.admin_erase_candidate(p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('data_requests.manage');
  v_d public.data_requests;
  v_u uuid;
  v_paths text[];
begin
  select * into v_d from public.data_requests where id = p_request for update;
  if v_d.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_u := v_d.user_id;
  if v_d.type <> 'deletion' or not exists (select 1 from public.profiles where user_id = v_u and role = 'candidate') then
    return jsonb_build_object('ok', false, 'error', 'not_erasable');
  end if;
  if v_d.status <> 'in_progress' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_d.status);
  end if;
  if v_d.identity_status <> 'verified' then
    return jsonb_build_object('ok', false, 'error', 'identity_not_verified');
  end if;
  if exists (select 1 from public.payout_requests where user_id = v_u and status in ('requested', 'approved')) then
    return jsonb_build_object('ok', false, 'error', 'payout_open');
  end if;

  select coalesce(array_agg(storage_path), '{}') into v_paths
  from public.candidate_files where candidate_id = v_u and status <> 'deleted';

  if v_d.erasure_started_at is null then
    -- Narrow, transaction-local bypass of the guards that keep submitted data immutable.
    perform set_config('samarth.allow_mobile_sync', 'on', true);
    perform set_config('samarth.erasure', 'on', true);
    update public.candidate_profiles set
      full_name = null, mobile_e164 = null, locality_id = null, pincode = null, education_code = null,
      education_stream_code = null, institution_name = null, experience_code = null, experience_years = null,
      availability_code = null, available_from = null, skill_codes = '{}', skills_other = '{}',
      expected_salary_min = null, expected_salary_max = null, salary_period = null, shift_codes = '{}',
      preferred_role = null, employment_type_codes = '{}', preferred_locality_ids = '{}',
      previous_job_title = null, previous_sector_id = null
    where user_id = v_u;
    delete from public.candidate_preferred_categories where candidate_id = v_u;
    delete from public.saved_jobs where candidate_id = v_u;
    delete from public.device_tokens where user_id = v_u;
    delete from public.notification_outbox where recipient_user_id = v_u and status = 'queued';
    delete from public.notifications where user_id = v_u;
    update public.candidate_files set status = 'deleted', deleted_at = now() where candidate_id = v_u and status <> 'deleted';
    -- Employers keep the fact and status of an application, not the person (PRD §13; D-113).
    update public.applications
    set profile_snapshot = jsonb_build_object('redacted', true, 'full_name', 'Deleted candidate'), cv_file_id = null,
        interview_location = null, interview_note = null
    where candidate_id = v_u;
    delete from public.referral_codes where user_id = v_u;
    update public.payout_requests set upi_id = 'erased@erased' where user_id = v_u;
    update public.profiles
    set account_status = 'deleted', status_reason = 'Erased on request ' || p_request, status_changed_by = v_uid,
        status_changed_at = now()
    where user_id = v_u;
    perform set_config('samarth.allow_mobile_sync', 'off', true);
    perform set_config('samarth.erasure', 'off', true);
    update public.data_requests set erasure_started_at = now(), handled_by = v_uid where id = p_request;
    perform app.write_audit('data_request.erasure_started', 'data_requests', p_request::text, null,
      jsonb_build_object('files', cardinality(v_paths)));
  end if;
  return jsonb_build_object('ok', true, 'user_id', v_u, 'paths', to_jsonb(v_paths));
end $$;

/** Marks the erasure finished once the server removed the files and soft-deleted the sign-in. */
create function public.admin_finish_erasure(p_request uuid, p_files_removed int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('data_requests.manage');
  v_d public.data_requests;
  v_auth_gone boolean;
begin
  select * into v_d from public.data_requests where id = p_request for update;
  if v_d.id is null or v_d.erasure_started_at is null then
    return jsonb_build_object('ok', false, 'error', 'erasure_not_started');
  end if;
  select (u.deleted_at is not null or (u.phone is null and u.email is null)) into v_auth_gone
  from auth.users u where u.id = v_d.user_id;
  if not coalesce(v_auth_gone, true) then
    return jsonb_build_object('ok', false, 'error', 'sign_in_not_removed');
  end if;
  update public.data_requests set erasure_completed_at = coalesce(erasure_completed_at, now()) where id = p_request;
  perform app.write_audit('data_request.erasure_completed', 'data_requests', p_request::text, null,
    jsonb_build_object('files_removed', p_files_removed));
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================================
-- 5.8 Orders, payment exceptions and reconciliation (payments.read)
-- =====================================================================================
alter table public.orders
  add column exception_note text check (exception_note is null or length(exception_note) <= 1000),
  add column exception_resolved_by uuid references public.profiles (user_id),
  add column exception_resolved_at timestamptz;

create function app.order_row_json(o public.orders) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'company_id', o.company_id,
    'company_name', (select c.name from public.companies c where c.id = o.company_id), 'job_id', o.job_id,
    'status', o.status, 'total_paise', o.total_paise, 'subtotal_paise', o.subtotal_paise, 'tax_paise', o.tax_paise,
    'currency', o.currency, 'created_at', o.created_at, 'paid_at', o.paid_at, 'expires_at', o.expires_at,
    'fulfilment_status', o.fulfilment_status, 'fulfilment_error', o.fulfilment_error,
    'exception_state', o.exception_state, 'exception_note', o.exception_note, 'exception_resolved_at', o.exception_resolved_at,
    'kinds', to_jsonb(app.order_kinds(o.id)),
    'refunded_paise', (select coalesce(sum(r.amount_paise), 0) from public.refunds r where r.order_id = o.id and r.status = 'processed'))
$$;

create function public.admin_orders(
  p_filter text default 'all', p_query text default null, p_limit int default 50, p_offset int default 0
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_like text := app.search_pattern(p_query);
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  perform app.require_admin('payments.read');
  return (
    with base as (
      select o.* from public.orders o join public.companies c on c.id = o.company_id
      where (v_like is null or o.order_number ilike v_like or c.name ilike v_like)
        and case coalesce(p_filter, 'all')
              when 'paid' then o.paid_at is not null
              when 'open' then o.status in ('created', 'pending')
              when 'failed' then o.status in ('failed', 'cancelled', 'expired')
              when 'exceptions' then o.exception_state <> 'none'
              when 'refunds' then o.status in ('refund_pending', 'refunded', 'partially_refunded')
                                  or exists (select 1 from public.refunds r where r.order_id = o.id)
              else true end
    )
    select jsonb_build_object('total', (select count(*) from base),
      'items', coalesce((select jsonb_agg(app.order_row_json(b) order by b.created_at desc)
        from (select * from base order by created_at desc limit v_limit offset greatest(coalesce(p_offset, 0), 0)) b), '[]'::jsonb)));
end $$;


create function public.admin_order(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_o public.orders;
begin
  perform app.require_admin('payments.read');
  select * into v_o from public.orders where id = p_order;
  if v_o.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'order', app.order_row_json(v_o),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', oi.package_snapshot ->> 'name', 'kind', oi.package_snapshot ->> 'kind',
        'quantity', oi.quantity, 'unit_price_paise', oi.unit_price_paise, 'line_total_paise', oi.line_total_paise))
      from public.order_items oi where oi.order_id = p_order), '[]'::jsonb),
    'job', (select jsonb_build_object('id', j.id, 'title', j.title, 'status', j.status) from public.jobs j where j.id = v_o.job_id),
    'transactions', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'provider', t.provider,
        'provider_order_id', t.provider_order_id, 'provider_payment_id', t.provider_payment_id, 'status', t.status,
        'amount_paise', t.amount_paise, 'method', t.method, 'signature_verified', t.signature_verified,
        'error_code', t.error_code, 'error_reason', t.error_reason, 'history', t.status_history, 'created_at', t.created_at)
        order by t.created_at)
      from public.payment_transactions t where t.order_id = p_order), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'event_type', e.event_type,
        'processing_status', e.processing_status, 'error', e.error, 'received_at', e.received_at,
        'amount', e.payload_redacted -> 'payment' ->> 'amount', 'payment_id', e.payload_redacted -> 'payment' ->> 'id')
        order by e.received_at)
      from public.payment_events e
      where e.payload_redacted -> 'payment' ->> 'order_id' in (select t.provider_order_id from public.payment_transactions t where t.order_id = p_order)
         or e.payload_redacted -> 'refund' ->> 'order_id' = p_order::text), '[]'::jsonb),
    'refunds', coalesce((select jsonb_agg(app.refund_json(r) order by r.created_at desc)
      from public.refunds r where r.order_id = p_order), '[]'::jsonb),
    'credits', coalesce((select jsonb_agg(jsonb_build_object('id', pc.id, 'total', pc.credits_total,
        'remaining', pc.credits_remaining, 'expires_at', pc.expires_at)) from public.post_credits pc where pc.order_id = p_order), '[]'::jsonb),
    'refundable_paise', app.refundable_paise(p_order),
    'notes', app.notes_json('order', p_order),
    'can_refund', app.has_permission('payments.refund'));
end $$;

/**
 * Resolves a payment exception (payments.refund, note required): retry_fulfilment (paid but not
 * delivered — runs the same idempotent fulfilment as the webhook) or resolve (records the outcome,
 * e.g. "duplicate capture refunded in the gateway", and clears the flag). The original exception stays
 * in the audit log.
 */
create function public.admin_resolve_order_exception(p_order uuid, p_action text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('payments.refund');
  v_o public.orders;
  v_r jsonb;
begin
  if coalesce(p_action, '') not in ('retry_fulfilment', 'resolve') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"action":"invalid"}'::jsonb);
  end if;
  if app.reason_error(p_note) is not null then
    return app.reason_error(p_note);
  end if;
  select * into v_o from public.orders where id = p_order for update;
  if v_o.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_action = 'retry_fulfilment' then
    if v_o.paid_at is null or v_o.fulfilment_status = 'fulfilled' then
      return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_o.fulfilment_status);
    end if;
    perform set_config('samarth.actor_kind', 'admin', true);
    v_r := app.fulfil_order(p_order);
    perform set_config('samarth.actor_kind', '', true);
    if not coalesce((v_r ->> 'ok')::boolean, false) then
      perform app.write_audit('order.fulfilment_retry_failed', 'orders', p_order::text, null,
        jsonb_build_object('result', v_r, 'note', btrim(p_note)));
      return jsonb_build_object('ok', false, 'error', 'fulfilment_failed', 'detail', v_r ->> 'error');
    end if;
    update public.orders set exception_state = 'none', exception_note = btrim(p_note), exception_resolved_by = v_uid,
      exception_resolved_at = now() where id = p_order;
  else
    if v_o.exception_state = 'none' then
      return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_o.exception_state);
    end if;
    update public.orders set exception_state = 'none', exception_note = btrim(p_note), exception_resolved_by = v_uid,
      exception_resolved_at = now() where id = p_order;
  end if;
  perform app.write_audit('order.exception_' || p_action, 'orders', p_order::text,
    jsonb_build_object('exception_state', v_o.exception_state, 'fulfilment_status', v_o.fulfilment_status),
    jsonb_build_object('note', btrim(p_note)));
  return jsonb_build_object('ok', true);
end $$;

-- A delayed flag clears itself when the verified webhook finally marks the order paid.
create function app.clear_webhook_delayed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.exception_state = 'webhook_delayed' and new.paid_at is not null and old.paid_at is null then
    new.exception_state := 'none';
  end if;
  return new;
end $$;
create trigger orders_clear_webhook_delayed before update on public.orders
  for each row execute function app.clear_webhook_delayed();

insert into public.app_settings (key, value, is_public, description) values
  ('payments.webhook_grace_minutes', '30', false,
   'Minutes after a verified checkout callback before a missing webhook is flagged for reconciliation')
on conflict (key) do nothing;

/**
 * Scheduled reconciliation: a checkout whose callback was verified but whose payment webhook has not
 * arrived within the grace period is flagged webhook_delayed and the Admin is alerted. The portal's
 * job runner then asks the gateway for the payment and feeds a found capture through the same
 * idempotent payment_process_event (event id "reconcile:<payment id>").
 */
create function app.flag_delayed_webhooks() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_o record;
  v_n int := 0;
begin
  for v_o in
    select o.id, o.order_number from public.orders o
    where o.paid_at is null and o.exception_state = 'none' and o.status in ('created', 'pending', 'expired', 'cancelled')
      and exists (select 1 from public.payment_transactions t where t.order_id = o.id and t.status = 'authorized'
                  and t.updated_at <= now() - make_interval(mins => app.setting_int('payments.webhook_grace_minutes', 30)))
    for update of o skip locked
  loop
    update public.orders set exception_state = 'webhook_delayed' where id = v_o.id;
    perform set_config('samarth.actor_kind', 'system', true);
    perform app.write_audit('payment.webhook_delayed', 'orders', v_o.id::text, null, jsonb_build_object('order_number', v_o.order_number));
    perform set_config('samarth.actor_kind', '', true);
    perform app.notify_admins('payments.read', 'admin_payment_exception',
      jsonb_build_object('order_number', v_o.order_number, 'exception', 'webhook_delayed'), '/orders/' || v_o.id,
      'payment_exception:' || v_o.id || ':webhook_delayed');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

/** Orders the job runner should reconcile against the gateway (service role). */
create function public.payment_reconciliation_candidates(p_limit int default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('order_id', o.id, 'provider', t.provider,
    'provider_order_id', t.provider_order_id, 'amount_paise', t.amount_paise)), '[]'::jsonb)
  from (select * from public.orders where exception_state = 'webhook_delayed' order by updated_at limit least(coalesce(p_limit, 20), 100)) o
  join public.payment_transactions t on t.order_id = o.id and t.status = 'authorized'
$$;

-- Admins hear about every new payment exception set by the webhook (amount, duplicate, late, unfulfilled).
create function app.notify_order_exception() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.exception_state not in ('none', 'webhook_delayed') and new.exception_state is distinct from old.exception_state then
    perform app.notify_admins('payments.read', 'admin_payment_exception',
      jsonb_build_object('order_number', new.order_number, 'exception', new.exception_state), '/orders/' || new.id,
      'payment_exception:' || new.id || ':' || new.exception_state);
  end if;
  return null;
end $$;
create trigger orders_notify_exception after update of exception_state on public.orders
  for each row execute function app.notify_order_exception();

-- =====================================================================================
-- 5.9 Refunds — single-Admin approval (D-81 as amended by D-109, D-114)
-- =====================================================================================
alter table public.refunds
  add column reviewed_by uuid references public.profiles (user_id),
  add column reviewed_at timestamptz,
  add column review_note text check (review_note is null or length(review_note) <= 1000),
  add column provider text check (provider is null or provider in ('razorpay', 'fake')),
  add column error text check (error is null or length(error) <= 300),
  add column processed_at timestamptz,
  add column revoke_credits boolean not null default false;
-- One open refund per order at a time keeps the amount cap simple and race-free.
create unique index refunds_one_open_per_order on public.refunds (order_id) where status in ('requested', 'processing');

create function app.refund_json(r public.refunds) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'order_id', r.order_id, 'amount_paise', r.amount_paise, 'reason', r.reason,
    'status', r.status, 'provider', r.provider, 'provider_refund_id', r.provider_refund_id, 'error', r.error,
    'revoke_credits', r.revoke_credits, 'created_at', r.created_at, 'reviewed_at', r.reviewed_at,
    'review_note', r.review_note, 'processed_at', r.processed_at,
    'requested_by_name', (select au.full_name from public.admin_users au where au.user_id = r.requested_by),
    'reviewed_by_name', (select au.full_name from public.admin_users au where au.user_id = r.reviewed_by))
$$;

create function app.guard_refund() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.amount_paise is distinct from old.amount_paise or new.order_id is distinct from old.order_id
     or new.transaction_id is distinct from old.transaction_id or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'refund amount and target are immutable' using errcode = 'insufficient_privilege';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'requested' and new.status in ('processing', 'rejected'))
    or (old.status = 'processing' and new.status in ('processed', 'failed'))
    or (old.status = 'failed' and new.status = 'processing')
  ) then
    raise exception 'illegal refund transition % -> %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger refunds_guard before update on public.refunds for each row execute function app.guard_refund();
create trigger refunds_no_delete before delete on public.refunds for each row execute function app.forbid_mutation();

/** Captured minus refunds that are requested, in progress or done. */
create function app.refundable_paise(p_order uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select greatest(
    coalesce((select sum(t.amount_paise) from public.payment_transactions t where t.order_id = p_order and t.status in ('captured', 'refunded')), 0)
    - coalesce((select sum(r.amount_paise) from public.refunds r where r.order_id = p_order and r.status in ('requested', 'processing', 'processed')), 0),
    0)
$$;

/** Records a refund request (refunds.request). Amount ≤ captured − already refunded/requested. */
create function public.admin_request_refund(p_order uuid, p_amount_paise bigint, p_reason text, p_revoke_credits boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('refunds.request');
  v_o public.orders;
  v_t public.payment_transactions;
  v_id uuid;
begin
  if app.reason_error(p_reason, 10) is not null then
    return app.reason_error(p_reason, 10);
  end if;
  select * into v_o from public.orders where id = p_order for update;
  if v_o.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_o.paid_at is null then
    return jsonb_build_object('ok', false, 'error', 'not_paid');
  end if;
  select * into v_t from public.payment_transactions where order_id = p_order and status in ('captured', 'refunded')
  order by created_at limit 1;
  if v_t.id is null then
    return jsonb_build_object('ok', false, 'error', 'no_capture');
  end if;
  if exists (select 1 from public.refunds where order_id = p_order and status in ('requested', 'processing')) then
    return jsonb_build_object('ok', false, 'error', 'refund_open');
  end if;
  if p_amount_paise is null or p_amount_paise < 100 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"amount":"too_small"}'::jsonb);
  end if;
  if p_amount_paise > app.refundable_paise(p_order) then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"amount":"over_cap"}'::jsonb,
      'refundable_paise', app.refundable_paise(p_order));
  end if;
  insert into public.refunds (order_id, transaction_id, amount_paise, reason, status, idempotency_key, requested_by, provider, revoke_credits)
  values (p_order, v_t.id, p_amount_paise, btrim(p_reason), 'requested', gen_random_uuid(), v_uid, v_t.provider, coalesce(p_revoke_credits, false))
  returning id into v_id;
  perform app.write_audit('refund.requested', 'refunds', v_id::text, null,
    jsonb_build_object('order_id', p_order, 'amount_paise', p_amount_paise, 'reason', btrim(p_reason), 'revoke_credits', p_revoke_credits));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

/**
 * Approves or rejects a requested refund (payments.refund at aal2; reason required). Approval moves
 * it to 'processing' and the order to refund_pending, and returns what the server needs to ask the
 * gateway. Nothing is refunded until the gateway confirms (payment_refund_result). Never automatic.
 */
create function public.admin_review_refund(p_refund uuid, p_decision text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('payments.refund');
  v_r public.refunds;
  v_t public.payment_transactions;
  v_o public.orders;
begin
  if coalesce(p_decision, '') not in ('approve', 'reject') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"decision":"invalid"}'::jsonb);
  end if;
  if app.reason_error(p_note) is not null then
    return app.reason_error(p_note);
  end if;
  select * into v_r from public.refunds where id = p_refund for update;
  if v_r.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_r.status <> 'requested' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_r.status);
  end if;
  update public.refunds
  set status = case when p_decision = 'approve' then 'processing' else 'rejected' end::public.refund_status,
      reviewed_by = v_uid, reviewed_at = now(), review_note = btrim(p_note)
  where id = p_refund;
  if p_decision = 'approve' then
    select * into v_o from public.orders where id = v_r.order_id for update;
    if v_o.status in ('paid', 'partially_refunded') then
      update public.orders set status = 'refund_pending' where id = v_o.id;
    end if;
  end if;
  perform app.write_audit('refund.' || case when p_decision = 'approve' then 'approved' else 'rejected' end, 'refunds',
    p_refund::text, jsonb_build_object('status', 'requested'),
    jsonb_build_object('status', case when p_decision = 'approve' then 'processing' else 'rejected' end, 'note', btrim(p_note)));
  select * into v_t from public.payment_transactions where id = v_r.transaction_id;
  return jsonb_build_object('ok', true, 'status', case when p_decision = 'approve' then 'processing' else 'rejected' end,
    'gateway', case when p_decision = 'approve' then jsonb_build_object('refund_id', v_r.id, 'provider', v_t.provider,
      'provider_payment_id', v_t.provider_payment_id, 'amount_paise', v_r.amount_paise, 'idempotency_key', v_r.idempotency_key) end);
end $$;

/** Re-sends a failed refund to the gateway (payments.refund, note required). */
create function public.admin_retry_refund(p_refund uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_admin('payments.refund');
  v_r public.refunds;
  v_t public.payment_transactions;
begin
  if app.reason_error(p_note) is not null then
    return app.reason_error(p_note);
  end if;
  select * into v_r from public.refunds where id = p_refund for update;
  if v_r.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_r.status <> 'failed' or v_r.provider_refund_id is not null then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_r.status);
  end if;
  if exists (select 1 from public.refunds where order_id = v_r.order_id and status in ('requested', 'processing')) then
    return jsonb_build_object('ok', false, 'error', 'refund_open');
  end if;
  update public.refunds set status = 'processing', error = null, review_note = btrim(p_note), reviewed_by = v_uid, reviewed_at = now()
  where id = p_refund;
  update public.orders set status = 'refund_pending' where id = v_r.order_id and status in ('paid', 'partially_refunded');
  perform app.write_audit('refund.retried', 'refunds', p_refund::text, jsonb_build_object('status', 'failed'),
    jsonb_build_object('status', 'processing', 'note', btrim(p_note)));
  select * into v_t from public.payment_transactions where id = v_r.transaction_id;
  return jsonb_build_object('ok', true, 'gateway', jsonb_build_object('refund_id', v_r.id, 'provider', v_t.provider,
    'provider_payment_id', v_t.provider_payment_id, 'amount_paise', v_r.amount_paise, 'idempotency_key', v_r.idempotency_key));
end $$;

/**
 * Gateway outcome for a refund (service role only: the refund API response or a verified refund
 * webhook). processed → order refunded / partially refunded, credits revoked when the request said
 * so, company notified. failed → order returns to its paid state. Idempotent.
 */
create function public.payment_refund_result(
  p_refund uuid, p_status text, p_provider_refund_id text default null, p_error text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_r public.refunds;
  v_o public.orders;
  v_captured bigint;
  v_done bigint;
  v_lot public.post_credits;
begin
  if coalesce(p_status, '') not in ('processed', 'failed', 'pending') then
    return jsonb_build_object('ok', false, 'error', 'invalid_status');
  end if;
  select * into v_r from public.refunds where id = p_refund for update;
  if v_r.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_status = 'pending' then
    -- Accepted by the gateway; the refund webhook (or reconciliation) reports the final result.
    if v_r.status <> 'processing' then
      return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_r.status);
    end if;
    update public.refunds set provider_refund_id = coalesce(nullif(btrim(coalesce(p_provider_refund_id, '')), ''), provider_refund_id)
    where id = p_refund;
    perform app.write_audit('refund.gateway_accepted', 'refunds', p_refund::text, null,
      jsonb_build_object('provider_refund_id', p_provider_refund_id));
    return jsonb_build_object('ok', true, 'result', 'pending');
  end if;
  if v_r.status = p_status::public.refund_status then
    return jsonb_build_object('ok', true, 'result', 'already_' || p_status);
  end if;
  if v_r.status <> 'processing' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state', 'state', v_r.status);
  end if;
  perform set_config('samarth.actor_kind', 'system', true);
  update public.refunds
  set status = p_status::public.refund_status,
      provider_refund_id = coalesce(nullif(btrim(coalesce(p_provider_refund_id, '')), ''), provider_refund_id),
      error = case when p_status = 'failed' then left(coalesce(p_error, 'gateway_error'), 300) end,
      processed_at = case when p_status = 'processed' then now() end
  where id = p_refund;
  select * into v_o from public.orders where id = v_r.order_id for update;
  if p_status = 'processed' then
    select coalesce(sum(t.amount_paise), 0) into v_captured from public.payment_transactions t
    where t.order_id = v_o.id and t.status in ('captured', 'refunded');
    select coalesce(sum(amount_paise), 0) into v_done from public.refunds where order_id = v_o.id and status = 'processed';
    update public.orders set status = case when v_done >= v_captured then 'refunded' else 'partially_refunded' end::public.order_status
    where id = v_o.id and status <> case when v_done >= v_captured then 'refunded' else 'partially_refunded' end::public.order_status;
    if v_r.revoke_credits then
      for v_lot in select * from public.post_credits where order_id = v_o.id and credits_remaining > 0 for update loop
        update public.post_credits set credits_remaining = 0 where id = v_lot.id;
        insert into public.credit_ledger (post_credit_id, delta, reason, balance_after, order_id)
        values (v_lot.id, -v_lot.credits_remaining, 'adjustment', app.company_credit_balance(v_lot.company_id), v_o.id);
      end loop;
    end if;
    perform app.notify_company(v_o.company_id, 'billing.view', 'refund_processed',
      jsonb_build_object('order_number', v_o.order_number, 'amount_paise', v_r.amount_paise), '/billing/orders/' || v_o.id,
      'refund_processed:' || v_r.id);
  else
    update public.orders
    set status = case when exists (select 1 from public.refunds where order_id = v_o.id and status = 'processed')
                      then 'partially_refunded' else 'paid' end::public.order_status
    where id = v_o.id and status = 'refund_pending';
    perform app.notify_admins('payments.refund', 'admin_refund_failed',
      jsonb_build_object('order_number', v_o.order_number), '/orders/' || v_o.id, 'refund_failed:' || v_r.id);
  end if;
  perform app.write_audit('refund.' || p_status, 'refunds', p_refund::text, jsonb_build_object('status', 'processing'),
    jsonb_build_object('status', p_status, 'provider_refund_id', p_provider_refund_id, 'error', p_error));
  perform set_config('samarth.actor_kind', '', true);
  return jsonb_build_object('ok', true, 'result', p_status);
end $$;

/** Our refund id for a gateway refund id (service role; refund webhooks). */
create function public.payment_refund_by_provider_id(p_provider_refund_id text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.refunds where provider_refund_id = p_provider_refund_id
$$;

create function public.admin_refunds(p_filter text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin('payments.read');
  return coalesce((select jsonb_agg(app.refund_json(r) || jsonb_build_object('order_number', o.order_number,
      'company_name', c.name, 'order_total_paise', o.total_paise) order by r.created_at desc)
    from public.refunds r join public.orders o on o.id = r.order_id join public.companies c on c.id = o.company_id
    where case coalesce(p_filter, 'open') when 'open' then r.status in ('requested', 'processing', 'failed')
               when 'closed' then r.status in ('processed', 'rejected') else true end
    limit 200), '[]'::jsonb);
end $$;

-- =====================================================================================
-- 5.10 Audit viewer (audit.read) — read-only, keyset paged.
-- =====================================================================================
create function public.admin_audit_log(
  p_from timestamptz default null, p_to timestamptz default null, p_actor text default null,
  p_action text default null, p_target_type text default null, p_target_id text default null,
  p_category text default null, p_before bigint default null, p_limit int default 50
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_actor uuid;
  v_actor_text text := nullif(btrim(coalesce(p_actor, '')), '');
  v_items jsonb;
begin
  perform app.require_admin('audit.read');
  if v_actor_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_actor := v_actor_text::uuid;
  elsif v_actor_text is not null then
    select id into v_actor from auth.users where lower(email) = lower(v_actor_text) limit 1;
    if v_actor is null then
      return jsonb_build_object('items', '[]'::jsonb, 'next_before', null);
    end if;
  end if;
  select coalesce(jsonb_agg(x order by (x ->> 'id')::bigint desc), '[]'::jsonb) into v_items from (
    select jsonb_build_object('id', a.id, 'at', a.created_at, 'actor_id', a.actor_id, 'actor_kind', a.actor_kind,
      'actor_role', a.actor_role,
      'actor_label', coalesce((select au.full_name from public.admin_users au where au.user_id = a.actor_id),
                              (select app.mask_email(u.email) from auth.users u where u.id = a.actor_id),
                              case when a.actor_id is null then 'system' end),
      'action', a.action, 'category', split_part(a.action, '.', 1), 'target_type', a.target_type,
      'target_id', a.target_id, 'before', a.before, 'after', a.after, 'request_id', a.request_id) x
    from audit.audit_log a
    where (p_from is null or a.created_at >= p_from)
      and (p_to is null or a.created_at < p_to)
      and (v_actor is null or a.actor_id = v_actor)
      and (nullif(btrim(coalesce(p_action, '')), '') is null or a.action ilike app.search_pattern(p_action))
      and (nullif(btrim(coalesce(p_target_type, '')), '') is null or a.target_type = btrim(p_target_type))
      and (nullif(btrim(coalesce(p_target_id, '')), '') is null or a.target_id = btrim(p_target_id))
      and (nullif(btrim(coalesce(p_category, '')), '') is null or a.action like btrim(p_category) || '.%')
      and (p_before is null or a.id < p_before)
    order by a.id desc
    limit v_limit) q;
  return jsonb_build_object('items', v_items,
    'next_before', case when jsonb_array_length(v_items) = v_limit then (v_items -> (v_limit - 1) ->> 'id')::bigint end);
end $$;

create function public.admin_audit_categories() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin('audit.read');
  return coalesce((select jsonb_agg(c order by c) from (select distinct split_part(action, '.', 1) c from audit.audit_log) q), '[]'::jsonb);
end $$;

-- =====================================================================================
-- Settings an operator may change without a release (content.manage): policy links, support contact.
-- =====================================================================================
create function public.admin_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_admin('content.manage');
  return coalesce((select jsonb_object_agg(s.key, jsonb_build_object('value', s.value, 'description', s.description,
      'updated_at', s.updated_at))
    from public.app_settings s where s.key in ('policy.urls', 'support.contact')), '{}'::jsonb);
end $$;

/**
 * Updates policy.urls or support.contact (content.manage, reason required). URLs must be https and
 * fields are allow-listed; the old and new values are audited.
 */
create function public.admin_update_setting(p_key text, p_value jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb;
  v_new jsonb := '{}'::jsonb;
  v_fields text[];
  f text;
  v text;
  v_errors jsonb := '{}'::jsonb;
begin
  perform app.require_admin('content.manage');
  if app.reason_error(p_reason) is not null then
    return app.reason_error(p_reason);
  end if;
  v_fields := case p_key when 'policy.urls' then array['privacy', 'terms', 'employer_terms', 'refunds', 'referral_terms']
                         when 'support.contact' then array['email', 'phone', 'hours'] end;
  if v_fields is null or jsonb_typeof(p_value) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"key":"invalid"}'::jsonb);
  end if;
  select value into v_old from public.app_settings where key = p_key for update;
  foreach f in array v_fields loop
    v := nullif(btrim(coalesce(p_value ->> f, '')), '');
    if v is not null then
      if p_key = 'policy.urls' and (v !~ '^https://[^\s]+$' or length(v) > 300) then
        v_errors := v_errors || jsonb_build_object(f, 'invalid');
      elsif f = 'email' and v !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        v_errors := v_errors || jsonb_build_object(f, 'invalid');
      elsif f = 'phone' and v !~ '^\+?[0-9 ()-]{8,20}$' then
        v_errors := v_errors || jsonb_build_object(f, 'invalid');
      elsif length(v) > 300 then
        v_errors := v_errors || jsonb_build_object(f, 'too_long');
      end if;
    end if;
    v_new := v_new || jsonb_build_object(f, v);
  end loop;
  if v_errors <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', v_errors);
  end if;
  v_new := v_new || jsonb_build_object('status', 'Set by an admin');
  -- Upsert: the row may be missing where the reference seed was not loaded.
  insert into public.app_settings (key, value, is_public, description)
  values (p_key, v_new, true, case p_key when 'policy.urls' then 'Policy document links (D-44)' else 'Support contact shown in apps' end)
  on conflict (key) do update set value = excluded.value;
  perform app.write_audit('settings.updated', 'app_settings', p_key, v_old, v_new || jsonb_build_object('reason', btrim(p_reason)));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.require_admin(text), app.search_pattern(text), app.mask_mobile(text), app.mask_email(text),
  app.reason_error(text, int), app.notify_company(uuid, text, text, jsonb, text, text), app.notes_json(text, uuid),
  app.moderation_json(text[], uuid), app.notify_report_created(), app.data_request_defaults(), app.notify_data_request(),
  app.data_request_json(public.data_requests), app.order_row_json(public.orders), app.clear_webhook_delayed(),
  app.flag_delayed_webhooks(), app.notify_order_exception(), app.guard_refund(), app.refundable_paise(uuid),
  app.refund_json(public.refunds)
  from public, anon, authenticated;

revoke execute on function public.admin_add_note(text, uuid, text), public.admin_dashboard(),
  public.admin_companies(text, text, text, uuid, int, int), public.admin_company(uuid),
  public.admin_set_company_verification(uuid, text, text), public.admin_set_company_status(uuid, text, text, uuid),
  public.admin_candidates(text, text, int, int), public.admin_candidate(uuid),
  public.admin_set_account_status(uuid, text, text, uuid), public.admin_cv_access(uuid, text),
  public.admin_jobs(text, text, boolean, int, int), public.admin_job(uuid),
  public.admin_moderate_job(uuid, text, text, text, uuid), public.admin_reports(text, int, int), public.admin_report(uuid),
  public.admin_update_report(uuid, text, text), public.admin_data_requests(text), public.admin_data_request(uuid),
  public.admin_create_data_request(uuid, text, text), public.admin_update_data_request(uuid, text, text),
  public.admin_data_request_export(uuid), public.admin_erase_candidate(uuid), public.admin_finish_erasure(uuid, int),
  public.admin_orders(text, text, int, int), public.admin_order(uuid), public.admin_resolve_order_exception(uuid, text, text),
  public.admin_request_refund(uuid, bigint, text, boolean), public.admin_review_refund(uuid, text, text),
  public.admin_retry_refund(uuid, text), public.admin_refunds(text),
  public.admin_audit_log(timestamptz, timestamptz, text, text, text, text, text, bigint, int), public.admin_audit_categories(),
  public.admin_settings(), public.admin_update_setting(text, jsonb, text)
  from public, anon;
grant execute on function public.admin_add_note(text, uuid, text), public.admin_dashboard(),
  public.admin_companies(text, text, text, uuid, int, int), public.admin_company(uuid),
  public.admin_set_company_verification(uuid, text, text), public.admin_set_company_status(uuid, text, text, uuid),
  public.admin_candidates(text, text, int, int), public.admin_candidate(uuid),
  public.admin_set_account_status(uuid, text, text, uuid), public.admin_cv_access(uuid, text),
  public.admin_jobs(text, text, boolean, int, int), public.admin_job(uuid),
  public.admin_moderate_job(uuid, text, text, text, uuid), public.admin_reports(text, int, int), public.admin_report(uuid),
  public.admin_update_report(uuid, text, text), public.admin_data_requests(text), public.admin_data_request(uuid),
  public.admin_create_data_request(uuid, text, text), public.admin_update_data_request(uuid, text, text),
  public.admin_data_request_export(uuid), public.admin_erase_candidate(uuid), public.admin_finish_erasure(uuid, int),
  public.admin_orders(text, text, int, int), public.admin_order(uuid), public.admin_resolve_order_exception(uuid, text, text),
  public.admin_request_refund(uuid, bigint, text, boolean), public.admin_review_refund(uuid, text, text),
  public.admin_retry_refund(uuid, text), public.admin_refunds(text),
  public.admin_audit_log(timestamptz, timestamptz, text, text, text, text, text, bigint, int), public.admin_audit_categories(),
  public.admin_settings(), public.admin_update_setting(text, jsonb, text)
  to authenticated;

-- Gateway-only entry points: never callable by a signed-in user.
revoke execute on function public.payment_refund_result(uuid, text, text, text), public.payment_reconciliation_candidates(int),
  public.payment_refund_by_provider_id(text)
  from public, anon, authenticated;
grant execute on function public.payment_refund_result(uuid, text, text, text), public.payment_reconciliation_candidates(int),
  public.payment_refund_by_provider_id(text)
  to service_role;
grant execute on all functions in schema app to service_role;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('samarth-flag-delayed-webhooks', '*/10 * * * *', 'select app.flag_delayed_webhooks()');
  else
    raise notice 'pg_cron not available: delayed-webhook flagging must be scheduled externally';
  end if;
end $$;
