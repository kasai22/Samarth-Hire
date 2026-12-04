-- Enterprise Phase E5.1: approved billing policies (D-100, D-103..D-106).
--
--  * D-100  Posting credits expire 12 months after purchase, cannot move between companies and are
--           never refunded automatically. Reminders 30 and 7 days before expiry. Expiry and
--           conditions are shown before checkout. Months and reminder days are admin-configurable.
--  * D-104  HR Administrators may buy packages and manage billing; the Company Owner can limit an
--           HR Administrator to view-only billing or no billing (enforced in has_company_permission).
--  * D-103  Closed or expired jobs are never reactivated. Duplicate makes a fresh draft, which needs
--           its own paid post or credit.
--  * D-105  A featured add-on is sold and applied only when the listing still runs for the whole
--           featured period. A period that cannot be delivered is flagged, never shortened.
--  * D-106  The fake payment provider is refused by the database unless `payments.fake_allowed` is
--           true. Only seed.sql (local development and automated tests) sets it; the application
--           also refuses to start with PAYMENT_PROVIDER=fake in production.

-- ---------------- D-100: credit policy settings ----------------
update public.app_settings
set value = '{"status":"approved","enforce":true,"months":12,"reminder_days":[30,7]}',
    description = 'Posting credits expire this many months after purchase (D-100). Employers are reminded the given number of days before expiry. Changes apply to credits bought afterwards.'
where key = 'credits.expiry_policy';
update public.app_settings
set value = '{"status":"approved","allowed":false}',
    description = 'Posting credits belong to the company that bought them and cannot be moved to another company (D-100).'
where key = 'credits.transfer_policy';
update public.app_settings
set value = '{"status":"approved","automatic":false,"exceptional_review":true}',
    description = 'Unused credits are not refunded automatically. Exceptional refunds need an authorised admin review under the refund policy (D-100).'
where key = 'credits.unused_refund_policy';

-- ---------------- D-106: fake provider switch (off unless seeded for development/tests) ----------------
insert into public.app_settings (key, value, is_public, description) values
  ('payments.fake_allowed', 'false', false,
   'Allows the development fake payment provider. Set only by seed.sql for local development and automated tests. Never true in production; no admin screen edits it.')
on conflict (key) do nothing;

-- ---------------- schema ----------------
alter table public.credit_ledger drop constraint credit_ledger_reason;
alter table public.credit_ledger
  add constraint credit_ledger_reason check (reason in ('purchase', 'publish', 'adjustment', 'expiry'));

-- D-104: per-member billing access. Applies to HR Administrators only (Owners always have full
-- billing; other roles have no billing permissions at all).
alter table public.company_members
  add column billing_access text not null default 'full' check (billing_access in ('full', 'view', 'none'));

insert into public.company_role_permissions (member_role, permission) values ('hr_admin', 'billing.purchase')
on conflict do nothing;

-- ---------------- helpers ----------------
/** Whether a role/billing-access pair grants a permission the role already has (D-104). */
create function app.member_permission_allowed(p_role text, p_billing_access text, p_permission text)
returns boolean
language sql immutable set search_path = '' as $$
  select p_permission not like 'billing.%'
      or p_role <> 'hr_admin'
      or p_billing_access = 'full'
      or (p_billing_access = 'view' and p_permission = 'billing.view')
$$;

/** Expiry for a credit lot bought at p_from (null while expiry is switched off). */
create function app.credit_lot_expiry(p_from timestamptz) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case when app.credit_expiry_enforced()
              then p_from + make_interval(months => coalesce((app.setting_json('credits.expiry_policy') ->> 'months')::int, 12))
         end
$$;

/** Credit conditions shown to employers before checkout and on the billing page (D-100). */
create function app.credit_terms() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'expiry_enforced', app.credit_expiry_enforced(),
    'expiry_months', coalesce((app.setting_json('credits.expiry_policy') ->> 'months')::int, 12),
    'reminder_days', coalesce(app.setting_json('credits.expiry_policy') -> 'reminder_days', '[30,7]'::jsonb),
    'transfer_allowed', coalesce((app.setting_json('credits.transfer_policy') ->> 'allowed')::boolean, false),
    'automatic_refund', coalesce((app.setting_json('credits.unused_refund_policy') ->> 'automatic')::boolean, false),
    'lot_expires_at_if_bought_now', app.credit_lot_expiry(now()))
$$;

/** A company's credit lots (usable only, or all with history), soonest expiry first. */
create function app.company_credit_lots(p_company uuid, p_all boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', pc.id, 'order_number', o.order_number, 'bought_at', pc.created_at, 'total', pc.credits_total,
      'remaining', pc.credits_remaining, 'expires_at', pc.expires_at,
      'expired', pc.expires_at is not null and pc.expires_at <= now())
    order by pc.expires_at nulls last, pc.created_at), '[]'::jsonb)
  from public.post_credits pc left join public.orders o on o.id = pc.order_id
  where pc.company_id = p_company
    and (p_all or (pc.credits_remaining > 0 and (pc.expires_at is null or pc.expires_at > now())))
$$;

-- Lots bought while expiry was pending approval get the approved term from their purchase date.
update public.post_credits set expires_at = app.credit_lot_expiry(created_at) where expires_at is null;

/** Active members of a company who may see billing (Owner, HR Admins with billing access). */
create function app.company_billing_recipients(p_company uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select cm.user_id
  from public.company_members cm
  join public.profiles pr on pr.user_id = cm.user_id
  join public.company_role_permissions rp on rp.member_role = cm.member_role and rp.permission = 'billing.view'
  where cm.company_id = p_company and cm.status = 'active' and pr.account_status = 'active'
    and app.member_permission_allowed(cm.member_role, cm.billing_access, 'billing.view')
$$;

/** Scheduled: zeroes lots past their expiry and records the expired credits in the ledger. */
create function app.expire_credit_lots() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_lot public.post_credits;
  v_count int := 0;
begin
  for v_lot in select * from public.post_credits
               where credits_remaining > 0 and expires_at is not null and expires_at <= now()
               order by expires_at for update skip locked loop
    update public.post_credits set credits_remaining = 0 where id = v_lot.id;
    insert into public.credit_ledger (post_credit_id, delta, reason, balance_after)
    values (v_lot.id, -v_lot.credits_remaining, 'expiry', app.company_credit_balance(v_lot.company_id));
    perform app.write_audit('credits.expired', 'post_credits', v_lot.id::text,
      jsonb_build_object('remaining', v_lot.credits_remaining), jsonb_build_object('remaining', 0));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

/**
 * Scheduled: reminds billing members before credits expire (D-100: 30 and 7 days by default). Each
 * lot gets one reminder per threshold; a lot first seen inside a smaller window gets only that one.
 */
create function app.send_credit_expiry_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_days int[];
  v_lot record;
  v_count int := 0;
begin
  if not app.credit_expiry_enforced() then
    return 0;
  end if;
  select array_agg(d::int order by d::int) into v_days
  from jsonb_array_elements_text(coalesce(app.setting_json('credits.expiry_policy') -> 'reminder_days', '[30,7]')) d;
  for v_lot in
    select pc.*, (select min(d) from unnest(v_days) d where pc.expires_at <= now() + make_interval(days => d)) as window_days
    from public.post_credits pc
    where pc.credits_remaining > 0 and pc.expires_at > now()
      and pc.expires_at <= now() + make_interval(days => coalesce((select max(d) from unnest(v_days) d), 0))
  loop
    perform app.notify_inbox(u, 'credits_expiring',
      jsonb_build_object('credits', v_lot.credits_remaining, 'days', v_lot.window_days,
        'date', to_char(v_lot.expires_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')),
      '/billing', 'credits_expiring:' || v_lot.id || ':' || v_lot.window_days || ':' || u)
    from app.company_billing_recipients(v_lot.company_id) u;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create function app.run_credit_policies() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  return jsonb_build_object('expired', app.expire_credit_lots(), 'reminded', app.send_credit_expiry_reminders());
end $$;

-- ---------------- D-106: database guard against the fake provider ----------------
create function app.guard_fake_payment_provider() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.provider = 'fake'
     and not coalesce((app.setting_json('payments.fake_allowed') #>> '{}')::boolean, false) then
    raise exception 'the fake payment provider is disabled in this environment' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger payment_transactions_fake_guard before insert or update of provider on public.payment_transactions
  for each row execute function app.guard_fake_payment_provider();
create trigger payment_events_fake_guard before insert on public.payment_events
  for each row execute function app.guard_fake_payment_provider();

-- ---------------- D-104: billing access enforced in the permission check ----------------
create or replace function app.has_company_permission(p_company uuid, p_permission text, p_allow_suspended boolean default false)
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.company_members cm
    join public.companies c on c.id = cm.company_id
    join public.profiles pr on pr.user_id = cm.user_id
    join public.company_role_permissions rp on rp.member_role = cm.member_role and rp.permission = p_permission
    where cm.company_id = p_company
      and cm.user_id = auth.uid()
      and cm.status = 'active'
      and pr.role = 'employer'
      and pr.account_status = 'active'
      and (p_allow_suspended or c.account_status = 'active')
      and app.member_permission_allowed(cm.member_role, cm.billing_access, p_permission)
  )
$$;

create or replace function public.employer_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_user auth.users;
  v_ep public.employer_profiles;
  v_cm public.company_members;
  v_suspended boolean;
begin
  select * into v_user from auth.users where id = v_uid;
  select * into v_ep from public.employer_profiles where user_id = v_uid;
  select * into v_cm from public.company_members where user_id = v_uid;
  select c.account_status <> 'active' into v_suspended from public.companies c where c.id = v_cm.company_id;
  return jsonb_build_object(
    'user_id', v_uid,
    'email', v_user.email,
    'email_verified', v_user.email_confirmed_at is not null,
    'full_name', v_ep.full_name,
    'mobile', v_ep.mobile_e164,
    'mobile_verified', v_ep.mobile_verified_at is not null,
    'company', case when v_cm.company_id is not null then app.company_json(v_cm.company_id) end,
    'role', v_cm.member_role,
    'member_status', v_cm.status,
    'company_suspended', coalesce(v_suspended, false),
    'permissions', coalesce((
      select jsonb_agg(rp.permission order by rp.permission)
      from public.company_role_permissions rp
      where rp.member_role = v_cm.member_role and v_cm.status = 'active'
        and app.member_permission_allowed(v_cm.member_role, v_cm.billing_access, rp.permission)
    ), '[]'::jsonb),
    'billing_access', v_cm.billing_access,
    'invitations', case when v_cm.company_id is null and v_user.email_confirmed_at is not null then coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'company_name', c.name, 'role', i.member_role,
                                          'expires_at', i.expires_at) order by i.created_at desc)
      from public.company_invitations i join public.companies c on c.id = i.company_id
      where i.email = lower(v_user.email) and i.status = 'pending' and i.expires_at > now()
        and c.account_status = 'active'), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;

create or replace function public.company_team() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_company uuid := app.my_company_id();
begin
  perform app.require_employer();
  if v_company is null or not app.has_company_permission(v_company, 'team.view', true) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', cm.user_id, 'full_name', ep.full_name, 'email', u.email, 'role', cm.member_role,
        'status', cm.status, 'billing_access', cm.billing_access, 'joined_at', cm.created_at, 'deactivated_at', cm.deactivated_at,
        'last_sign_in_at', u.last_sign_in_at, 'is_me', cm.user_id = auth.uid(),
        'assigned_jobs', (select count(*) from public.job_assignments ja join public.jobs j on j.id = ja.job_id
                          where ja.user_id = cm.user_id and j.company_id = v_company))
        order by (cm.member_role = 'owner') desc, cm.status, ep.full_name)
      from public.company_members cm
      join public.employer_profiles ep on ep.user_id = cm.user_id
      join auth.users u on u.id = cm.user_id
      where cm.company_id = v_company), '[]'::jsonb),
    -- Only team managers see who is invited.
    'invitations', case when app.has_company_permission(v_company, 'team.manage', true) then coalesce((
      select jsonb_agg(app.invitation_json(i) order by i.created_at desc)
      from public.company_invitations i
      where i.company_id = v_company and i.status in ('pending', 'expired')), '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;

-- A role change starts from the role's full permissions; the Owner can limit billing again.
create function app.reset_billing_access_on_role_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.member_role is distinct from old.member_role then
    new.billing_access := 'full';
  end if;
  return new;
end $$;
create trigger company_members_billing_access_reset before update of member_role on public.company_members
  for each row execute function app.reset_billing_access_on_role_change();

/**
 * Owner only: sets an HR Administrator's billing access (full, view or none). Audited; the member is
 * told. Checked again by has_company_permission on every billing RPC.
 */
create function public.set_company_member_billing_access(p_user uuid, p_access text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_cm public.company_members := app.target_member(v_company, p_user);
begin
  if app.my_company_role(v_company) <> 'owner' then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if v_cm.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if coalesce(p_access, '') not in ('full', 'view', 'none') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"billing_access":"invalid"}'::jsonb);
  end if;
  if v_cm.member_role <> 'hr_admin' then
    return jsonb_build_object('ok', false, 'error', 'not_hr_admin');
  end if;
  if v_cm.billing_access = p_access then
    return jsonb_build_object('ok', true);
  end if;
  update public.company_members set billing_access = p_access where company_id = v_company and user_id = p_user;
  perform app.write_audit('team.billing_access_changed', 'company_members', p_user::text,
    jsonb_build_object('billing_access', v_cm.billing_access), jsonb_build_object('billing_access', p_access));
  perform app.notify_inbox(p_user, 'team_billing_access_changed', jsonb_build_object('access', p_access), '/dashboard',
    'team_billing:' || p_user || ':' || p_access || ':' || extract(epoch from clock_timestamp()));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- D-103: closed or expired jobs are not reactivated ----------------
delete from app.job_transitions
where from_status in ('closed', 'expired') and to_status in ('payment_pending', 'active') and actor = 'system';

create or replace function app.fulfil_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_job public.jobs;
  v_item record;
  v_lot public.post_credits;
  v_kinds text[];
  v_errors text[] := '{}';
  v_post jsonb;
  v_bundle jsonb;
  v_featured jsonb;
begin
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null or v_order.status <> 'paid' then
    return jsonb_build_object('ok', false, 'error', 'not_paid');
  end if;
  if v_order.fulfilment_status = 'fulfilled' then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  update public.orders set fulfilment_attempts = fulfilment_attempts + 1 where id = p_order;
  v_kinds := app.order_kinds(p_order);
  select oi.package_snapshot || jsonb_build_object('quantity', oi.quantity) into v_post
  from public.order_items oi where oi.order_id = p_order and oi.package_snapshot ->> 'kind' = 'single_post' limit 1;
  select oi.package_snapshot || jsonb_build_object('quantity', oi.quantity) into v_bundle
  from public.order_items oi where oi.order_id = p_order and oi.package_snapshot ->> 'kind' = 'bundle' limit 1;
  select oi.package_snapshot into v_featured
  from public.order_items oi where oi.order_id = p_order and oi.package_snapshot ->> 'kind' = 'featured_addon' limit 1;

  -- 1. Bundle credits: granted whenever the bundle is paid for, independent of the job.
  if v_bundle is not null then
    insert into public.post_credits (company_id, order_id, credits_total, credits_remaining,
                                     validity_days_per_post, expires_at)
    values (v_order.company_id, p_order, (v_bundle ->> 'credits')::int * (v_bundle ->> 'quantity')::int,
            (v_bundle ->> 'credits')::int * (v_bundle ->> 'quantity')::int, (v_bundle ->> 'validity_days')::int,
            app.credit_lot_expiry(now()))
    on conflict (order_id) do nothing
    returning * into v_lot;
    if v_lot.id is not null then
      insert into public.credit_ledger (post_credit_id, order_id, delta, reason, actor_id, balance_after)
      values (v_lot.id, p_order, v_lot.credits_total, 'purchase', v_order.created_by,
              app.company_credit_balance(v_order.company_id));
      perform app.write_audit('credits.granted', 'post_credits', v_lot.id::text, null,
        jsonb_build_object('order_id', p_order, 'credits', v_lot.credits_total, 'expires_at', v_lot.expires_at));
    else
      select * into v_lot from public.post_credits where order_id = p_order;
    end if;
  end if;

  -- 2. Publish the order's job (standard post, or one credit from this order's bundle).
  if v_order.job_id is not null then
    select * into v_job from public.jobs where id = v_order.job_id for update;
  end if;
  if v_job.id is not null and (v_post is not null or v_bundle is not null) then
    if exists (select 1 from public.job_publications p where p.order_id = p_order) then
      null; -- already published by an earlier attempt
    elsif v_job.status in ('active', 'paused') then
      v_errors := array_append(v_errors, 'already_published');
    elsif v_job.status not in ('draft', 'payment_pending') then
      -- Closed or expired jobs are never reactivated: they are duplicated into a new draft (D-103).
      v_errors := array_append(v_errors, 'job_not_publishable');
    elsif app.job_errors(to_jsonb(v_job), true) <> '{}'::jsonb then
      v_errors := array_append(v_errors, 'job_not_ready');
    elsif v_post is not null then
      perform app.publish_job(v_job.id, (v_post ->> 'validity_days')::int, 'order', p_order, null, v_order.created_by);
    else
      perform app.consume_credit(v_lot.id, v_job.id, p_order, v_order.created_by);
      perform app.publish_job(v_job.id, v_lot.validity_days_per_post, 'order', p_order, v_lot.id, v_order.created_by);
    end if;
  end if;

  -- 3. Featured add-on: only on an active listing that still runs for the whole featured period
  --    (D-105). A period that cannot be delivered in full is not shortened: it is flagged for review.
  if v_featured is not null then
    select * into v_job from public.jobs where id = v_order.job_id;
    if v_job.id is not null and v_job.status = 'active'
       and v_job.expires_at >= greatest(coalesce(v_job.featured_until, now()), now())
                               + make_interval(days => (v_featured ->> 'featured_days')::int) then
      update public.jobs
      set featured_until = greatest(coalesce(featured_until, now()), now())
                           + make_interval(days => (v_featured ->> 'featured_days')::int)
      where id = v_job.id;
      perform app.write_audit('job.featured', 'jobs', v_job.id::text,
        jsonb_build_object('featured_until', v_job.featured_until),
        jsonb_build_object('order_id', p_order, 'featured_until',
          (select featured_until from public.jobs where id = v_job.id)));
    else
      v_errors := array_append(v_errors, 'featured_not_applied');
    end if;
  end if;

  -- A job still waiting on this order goes back to draft if it could not be published.
  if v_order.job_id is not null then
    perform app.system_job_status(v_order.job_id, 'draft', 'payment_unfulfilled')
    from public.jobs j where j.id = v_order.job_id and j.status = 'payment_pending'
      and not exists (select 1 from public.orders o where o.job_id = j.id and o.id <> p_order
                      and o.status in ('created', 'pending'));
  end if;

  update public.orders
  set fulfilment_status = case when cardinality(v_errors) = 0 then 'fulfilled' else 'failed' end::public.fulfilment_status,
      fulfilment_error = nullif(array_to_string(v_errors, ','), ''),
      exception_state = case when cardinality(v_errors) > 0 and exception_state = 'none'
                             then 'paid_unfulfilled' else exception_state end
  where id = p_order;
  perform app.write_audit(case when cardinality(v_errors) = 0 then 'order.fulfilled' else 'order.fulfilment_failed' end,
    'orders', p_order::text, null, jsonb_build_object('kinds', v_kinds, 'errors', v_errors));
  return jsonb_build_object('ok', cardinality(v_errors) = 0, 'errors', to_jsonb(v_errors));
end $$;

create or replace function public.create_checkout(p_job uuid, p_lines jsonb, p_idempotency uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_order public.orders;
  v_job public.jobs;
  v_company uuid;
  v_price jsonb;
  v_codes text[];
  v_kinds text[];
  v_publish boolean;
  v_featured boolean;
  v_featured_days int;
  v_validity int;
  v_open uuid;
  v_minutes int;
begin
  if p_idempotency is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select * into v_order from public.orders where idempotency_key = p_idempotency;
  if v_order.id is not null then
    if v_order.created_by <> v_uid then
      raise exception 'forbidden' using errcode = 'insufficient_privilege';
    end if;
    return jsonb_build_object('ok', true, 'order_id', v_order.id, 'order_number', v_order.order_number,
      'total_paise', v_order.total_paise, 'replayed', true);
  end if;

  v_price := app.price_lines(p_lines);
  if not (v_price ->> 'ok')::boolean then
    return jsonb_build_object('ok', false, 'error', v_price ->> 'error');
  end if;
  select array_agg(l ->> 'code'), array_agg(l ->> 'kind') into v_codes, v_kinds
  from jsonb_array_elements(v_price -> 'lines') l;
  v_publish := 'single_post' = any(v_kinds) or 'bundle' = any(v_kinds);
  v_featured := 'featured_addon' = any(v_kinds);
  -- Allowed baskets: post [+ featured], bundle [+ featured] (with a job), featured (live job), bundle alone.
  if (select count(distinct c) from unnest(v_codes) c) <> cardinality(v_codes)
     or ('single_post' = any(v_kinds) and 'bundle' = any(v_kinds))
     or exists (select 1 from jsonb_array_elements(v_price -> 'lines') l
                where l ->> 'kind' in ('single_post', 'featured_addon') and (l ->> 'quantity')::int <> 1)
     or (p_job is null and ('single_post' = any(v_kinds) or v_featured))
     or (p_job is not null and 'bundle' = any(v_kinds)
         and exists (select 1 from jsonb_array_elements(v_price -> 'lines') l
                     where l ->> 'kind' = 'bundle' and (l ->> 'quantity')::int <> 1)) then
    return jsonb_build_object('ok', false, 'error', 'invalid_combination');
  end if;

  if p_job is null then
    v_company := app.my_company_id();
  else
    select * into v_job from public.jobs where id = p_job for update;
    if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
    if not app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by)
       or (v_publish and not app.has_company_permission(v_job.company_id, 'jobs.publish')) then
      raise exception 'forbidden' using errcode = 'insufficient_privilege';
    end if;
    v_company := v_job.company_id;
  end if;
  if v_company is null or not app.has_company_permission(v_company, 'billing.purchase') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;

  if v_job.id is not null then
    -- A stale order must not block a new attempt.
    perform app.expire_order(o.id) from public.orders o
    where o.job_id = v_job.id and o.status in ('created', 'pending') and o.expires_at <= now();
    select * into v_job from public.jobs where id = p_job;
    select o.id into v_open from public.orders o where o.job_id = v_job.id and o.status in ('created', 'pending') limit 1;
    if v_open is not null then
      return jsonb_build_object('ok', false, 'error', 'open_order', 'order_id', v_open);
    end if;
    select (l -> 'snapshot' ->> 'featured_days')::int into v_featured_days
    from jsonb_array_elements(v_price -> 'lines') l where l ->> 'kind' = 'featured_addon';
    select (l -> 'snapshot' ->> 'validity_days')::int into v_validity
    from jsonb_array_elements(v_price -> 'lines') l where l ->> 'kind' in ('single_post', 'bundle');
    if v_publish then
      -- Closed or expired jobs are not reactivated: Duplicate makes a new draft (D-103).
      if v_job.status in ('closed', 'expired') then
        return jsonb_build_object('ok', false, 'error', 'repost_requires_duplicate');
      end if;
      if v_job.status <> 'draft' then
        return jsonb_build_object('ok', false, 'error', 'invalid_state');
      end if;
      if app.job_errors(to_jsonb(v_job), true) <> '{}'::jsonb then
        return jsonb_build_object('ok', false, 'error', 'not_ready', 'fields', app.job_errors(to_jsonb(v_job), true));
      end if;
      -- The new listing must run for the whole featured period (D-105).
      if v_featured and least(now() + make_interval(days => v_validity), app.deadline_end(v_job.application_deadline))
                        < now() + make_interval(days => v_featured_days) then
        return jsonb_build_object('ok', false, 'error', 'featured_too_short');
      end if;
    else
      -- Featured only: an active listing with at least the whole featured period left (D-105).
      if v_job.status <> 'active' then
        return jsonb_build_object('ok', false, 'error', 'invalid_state');
      end if;
      if v_job.featured_until > now() then
        return jsonb_build_object('ok', false, 'error', 'already_featured');
      end if;
      if v_job.expires_at < now() + make_interval(days => v_featured_days) then
        return jsonb_build_object('ok', false, 'error', 'featured_too_short');
      end if;
    end if;
  end if;

  v_minutes := coalesce((app.setting_json('order.expiry_minutes') #>> '{}')::int, 30);
  insert into public.orders (company_id, job_id, subtotal_paise, tax_paise, total_paise, tax_mode, tax_rate_bps,
                             idempotency_key, expires_at, created_by)
  values (v_company, v_job.id, (v_price ->> 'subtotal_paise')::bigint, (v_price ->> 'tax_paise')::bigint,
          (v_price ->> 'total_paise')::bigint, (v_price ->> 'tax_mode')::public.tax_mode,
          (v_price ->> 'tax_rate_bps')::int, p_idempotency, now() + make_interval(mins => v_minutes), v_uid)
  returning * into v_order;
  insert into public.order_items (order_id, package_id, package_snapshot, quantity, unit_price_paise, line_total_paise)
  select v_order.id, (l ->> 'package_id')::uuid, l -> 'snapshot', (l ->> 'quantity')::int,
         (l ->> 'unit_price_paise')::bigint, (l ->> 'line_total_paise')::bigint
  from jsonb_array_elements(v_price -> 'lines') l;
  if v_job.id is not null and v_publish then
    perform app.system_job_status(v_job.id, 'payment_pending', 'checkout_started');
  end if;
  perform app.write_audit('order.created', 'orders', v_order.id::text, null,
    jsonb_build_object('order_number', v_order.order_number, 'job_id', v_job.id, 'codes', to_jsonb(v_codes),
      'subtotal_paise', v_order.subtotal_paise, 'tax_paise', v_order.tax_paise, 'total_paise', v_order.total_paise));
  perform app.track_server('job_checkout_started', v_uid,
    jsonb_build_object('order_id', v_order.id, 'package_codes', to_jsonb(v_codes), 'amount_paise', v_order.total_paise));
  return jsonb_build_object('ok', true, 'order_id', v_order.id, 'order_number', v_order.order_number,
    'total_paise', v_order.total_paise);
end $$;

create or replace function public.publish_with_credit(p_job uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_job public.jobs;
  v_lot public.post_credits;
  v_balance int;
  v_expires timestamptz;
begin
  select * into v_job from public.jobs where id = p_job for update;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by)
     or not app.has_company_permission(v_job.company_id, 'jobs.publish') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if v_job.status in ('active', 'paused') then
    return jsonb_build_object('ok', false, 'error', 'already_published');
  end if;
  if v_job.status = 'payment_pending' then
    return jsonb_build_object('ok', false, 'error', 'open_order');
  end if;
  if v_job.status in ('closed', 'expired') then
    return jsonb_build_object('ok', false, 'error', 'repost_requires_duplicate');
  end if;
  if v_job.status <> 'draft' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if app.job_errors(to_jsonb(v_job), true) <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'not_ready', 'fields', app.job_errors(to_jsonb(v_job), true));
  end if;
  select * into v_lot from public.post_credits
  where company_id = v_job.company_id and credits_remaining > 0 and (expires_at is null or expires_at > now())
  order by expires_at nulls last, created_at
  limit 1
  for update;
  if v_lot.id is null then
    return jsonb_build_object('ok', false, 'error', 'no_credits');
  end if;
  v_balance := app.consume_credit(v_lot.id, v_job.id, null, v_uid);
  v_expires := app.publish_job(v_job.id, v_lot.validity_days_per_post, 'credit', null, v_lot.id, v_uid);
  perform app.write_audit('credits.used', 'post_credits', v_lot.id::text, null,
    jsonb_build_object('job_id', v_job.id, 'balance_after', v_balance));
  return jsonb_build_object('ok', true, 'expires_at', v_expires, 'credits_remaining', v_balance);
end $$;

create or replace function public.employer_checkout(p_job uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs;
  v_open public.orders;
begin
  perform app.require_employer();
  select * into v_job from public.jobs where id = p_job;
  if v_job.id is null or not app.can_view_job(v_job.company_id, v_job.id, v_job.created_by) then
    return null;
  end if;
  select * into v_open from public.orders o
  where o.job_id = p_job and o.status in ('created', 'pending') and o.expires_at > now()
  order by o.created_at desc limit 1;
  return jsonb_build_object(
    'job', jsonb_build_object('id', v_job.id, 'title', v_job.title, 'status', v_job.status,
      'expires_at', v_job.expires_at, 'featured_until', v_job.featured_until,
      'application_deadline', v_job.application_deadline,
      'deadline_end', app.deadline_end(v_job.application_deadline)),
    'publish_errors', app.job_errors(to_jsonb(v_job), true),
    'packages', coalesce((
      select jsonb_agg(jsonb_build_object('code', p.code, 'kind', p.kind, 'name_en', p.name_en, 'name_te', p.name_te,
        'description_en', p.description_en, 'description_te', p.description_te, 'price_paise', p.price_paise,
        'tax_mode', p.tax_mode, 'tax_rate_bps', p.tax_rate_bps, 'validity_days', p.validity_days,
        'featured_days', p.featured_days, 'credits', p.credits) order by p.sort_order)
      from public.packages p where p.is_active and p.is_purchasable and p.kind <> 'candidate_database'), '[]'::jsonb),
    'credits_remaining', case when app.has_company_permission(v_job.company_id, 'jobs.publish')
                              then app.company_credit_balance(v_job.company_id) else 0 end,
    -- Credit conditions shown before anyone pays (D-100).
    'credit_terms', app.credit_terms(),
    'credit_lots', case when app.has_company_permission(v_job.company_id, 'jobs.publish')
                        then app.company_credit_lots(v_job.company_id, false) else '[]'::jsonb end,
    'open_order', case when v_open.id is null then null
                       else jsonb_build_object('id', v_open.id, 'order_number', v_open.order_number) end,
    'can', jsonb_build_object(
      'manage', app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by),
      'publish', app.has_company_permission(v_job.company_id, 'jobs.publish'),
      'purchase', app.has_company_permission(v_job.company_id, 'billing.purchase')));
end $$;

create or replace function public.employer_billing() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid;
begin
  perform app.require_employer();
  select c into v_company from app.my_company_ids() c
  where app.has_company_permission(c, 'billing.view', true) limit 1;
  if v_company is null then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'credits', jsonb_build_object(
      'purchased', (select coalesce(sum(credits_total), 0) from public.post_credits where company_id = v_company),
      'used', (select coalesce(-sum(l.delta), 0) from public.credit_ledger l join public.post_credits pc on pc.id = l.post_credit_id
               where pc.company_id = v_company and l.reason = 'publish'),
      'remaining', app.company_credit_balance(v_company),
      'expired', (select coalesce(-sum(l.delta), 0) from public.credit_ledger l join public.post_credits pc on pc.id = l.post_credit_id
                  where pc.company_id = v_company and l.reason = 'expiry'),
      'expiry_enforced', app.credit_expiry_enforced()),
    'credit_terms', app.credit_terms(),
    'lots', app.company_credit_lots(v_company, true),
    'ledger', coalesce((select jsonb_agg(x order by x ->> 'at' desc) from (
      select jsonb_build_object('at', l.created_at, 'delta', l.delta, 'reason', l.reason, 'balance_after', l.balance_after,
        'job_id', l.job_id, 'job_title', j.title, 'order_number', o.order_number,
        'actor', (select ep.full_name from public.employer_profiles ep where ep.user_id = l.actor_id)) x
      from public.credit_ledger l
      join public.post_credits pc on pc.id = l.post_credit_id
      left join public.jobs j on j.id = l.job_id
      left join public.orders o on o.id = coalesce(l.order_id, pc.order_id)
      where pc.company_id = v_company
      order by l.created_at desc limit 50) s), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(x order by x ->> 'created_at' desc) from (
      select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status,
        'total_paise', o.total_paise, 'created_at', o.created_at, 'paid_at', o.paid_at,
        'fulfilment_status', o.fulfilment_status, 'exception_state', o.exception_state,
        'kinds', to_jsonb(app.order_kinds(o.id)), 'job_title', j.title) x
      from public.orders o left join public.jobs j on j.id = o.job_id
      where o.company_id = v_company order by o.created_at desc limit 50) s), '[]'::jsonb),
    'packages', coalesce((
      select jsonb_agg(jsonb_build_object('code', p.code, 'kind', p.kind, 'name_en', p.name_en, 'name_te', p.name_te,
        'description_en', p.description_en, 'description_te', p.description_te, 'price_paise', p.price_paise,
        'tax_mode', p.tax_mode, 'tax_rate_bps', p.tax_rate_bps, 'validity_days', p.validity_days,
        'featured_days', p.featured_days, 'credits', p.credits, 'is_purchasable', p.is_purchasable) order by p.sort_order)
      from public.packages p where p.is_active or p.kind = 'candidate_database'), '[]'::jsonb),
    'can', jsonb_build_object('purchase', app.has_company_permission(v_company, 'billing.purchase')));
end $$;

create or replace function public.admin_packages() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.has_permission('packages.manage') or app.has_permission('payments.read')) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'packages', coalesce((select jsonb_agg(to_jsonb(p) order by p.sort_order) from public.packages p), '[]'::jsonb),
    'policies', coalesce((select jsonb_object_agg(s.key, s.value) from public.app_settings s
                          where s.key in ('credits.expiry_policy', 'credits.transfer_policy',
                                          'credits.unused_refund_policy', 'order.expiry_minutes')), '{}'::jsonb),
    'credit_terms', app.credit_terms(),
    'can_manage', app.has_permission('packages.manage'));
end $$;

/**
 * Admin (packages.manage): credit expiry months and reminder days (D-100). Audited, reason
 * required. New terms apply to credits bought afterwards; existing lots keep their expiry.
 * Transfer and automatic refunds stay off: no transfer or refund flow exists to switch on.
 */
create function public.admin_update_credit_policy(p jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := app.setting_json('credits.expiry_policy');
  v_new jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_months text := p ->> 'months';
  v_days int[];
  e jsonb := '{}'::jsonb;
begin
  if not app.has_permission('packages.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if length(v_reason) < 5 then e := e || '{"reason":"required"}'; end if;
  if coalesce(v_months, '') !~ '^[0-9]{1,3}$' or v_months::int not between 1 and 60 then
    e := e || '{"months":"range"}';
  end if;
  if jsonb_typeof(p -> 'reminder_days') <> 'array'
     or jsonb_array_length(p -> 'reminder_days') not between 1 and 3
     or exists (select 1 from jsonb_array_elements_text(p -> 'reminder_days') d
                where d !~ '^[0-9]{1,3}$' or d::int not between 1 and 90) then
    e := e || '{"reminder_days":"range"}';
  else
    select array_agg(distinct d::int order by d::int desc) into v_days
    from jsonb_array_elements_text(p -> 'reminder_days') d;
  end if;
  if e <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', e);
  end if;
  v_new := v_old || jsonb_build_object('months', v_months::int, 'reminder_days', to_jsonb(v_days));
  perform set_config('samarth.reason', v_reason, true);
  update public.app_settings set value = v_new, updated_by = auth.uid(), updated_at = now()
  where key = 'credits.expiry_policy';
  perform app.write_audit('credits.policy_updated', 'app_settings', 'credits.expiry_policy', v_old, v_new);
  perform set_config('samarth.reason', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- schedule ----------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 09:00 IST daily.
    perform cron.schedule('samarth-credit-policies', '30 3 * * *', 'select app.run_credit_policies()');
  end if;
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.credit_lot_expiry(timestamptz), app.credit_terms(), app.company_credit_lots(uuid, boolean),
  app.company_billing_recipients(uuid), app.expire_credit_lots(), app.send_credit_expiry_reminders(),
  app.run_credit_policies(), app.guard_fake_payment_provider(), app.reset_billing_access_on_role_change()
  from public, anon, authenticated;
-- Called only inside security definer functions (has_company_permission, employer_me).
revoke execute on function app.member_permission_allowed(text, text, text) from public, anon, authenticated;
revoke execute on function public.set_company_member_billing_access(uuid, text),
  public.admin_update_credit_policy(jsonb, text) from public, anon;
grant execute on function public.set_company_member_billing_access(uuid, text),
  public.admin_update_credit_policy(jsonb, text) to authenticated;
grant execute on all functions in schema app to service_role;
