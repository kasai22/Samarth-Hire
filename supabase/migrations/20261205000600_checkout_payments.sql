-- Enterprise Phase E5: checkout, orders, payments, posting credits and receipts (brief §7–§9).
--
-- Money is recorded only by the payment server (service role) after it has verified the provider's
-- signature. A job is published only inside app.fulfil_order (a verified, captured payment of the
-- exact order amount) or public.publish_with_credit (D-88). The browser's success redirect records
-- a verified callback and nothing else. Prices come from public.packages (admin-configurable) and
-- are snapshotted on each order line; clients never send amounts.

-- ---------------- pending business decisions: stored, not enforced (D-100) ----------------
insert into public.app_settings (key, value, is_public, description) values
  ('credits.expiry_policy', '{"status":"pending_approval","enforce":false}', false,
   'Bundle credit expiry. While enforce=false credits do not expire. If approved, each credit lot expires after the bundle package credit_validity_days.'),
  ('credits.transfer_policy', '{"status":"pending_approval","allowed":false}', false,
   'Moving credits between companies. Not available until approved.'),
  ('credits.unused_refund_policy', '{"status":"pending_approval","automatic":false}', false,
   'Refunds for unused credits. Never automatic; requests go to finance review until a policy is approved.')
on conflict (key) do nothing;

-- The seeded bundle text promised a 180-day use window, which is not an approved rule (D-100).
update public.packages
set description_en = 'Five standard posts. Each post is live for 30 days.'
where code = 'bundle_5' and description_en = 'Five standard posts. Each post is live for 30 days. Use within 180 days.';

-- ---------------- schema ----------------
alter table public.post_credits alter column expires_at drop not null;
alter table public.packages add column updated_by uuid;
alter table public.credit_ledger
  add column order_id uuid references public.orders (id),
  add column actor_id uuid,
  add column balance_after int check (balance_after >= 0),
  add constraint credit_ledger_reason check (reason in ('purchase', 'publish', 'adjustment'));
-- One purchase entry per credit lot (a lot is created once per paid order).
create unique index credit_ledger_one_purchase on public.credit_ledger (post_credit_id) where reason = 'purchase';
create index credit_ledger_job_idx on public.credit_ledger (job_id) where job_id is not null;

-- Each time a job goes live through payment or a credit (receipts, analytics, duplicate guards).
create table public.job_publications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id),
  company_id uuid not null references public.companies (id),
  source text not null check (source in ('order', 'credit')),
  order_id uuid references public.orders (id),
  post_credit_id uuid references public.post_credits (id),
  published_by uuid,
  published_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint publication_has_source check (
    (source = 'order' and order_id is not null) or (source = 'credit' and post_credit_id is not null))
);
-- An order publishes at most one job, once.
create unique index job_publications_order_once on public.job_publications (order_id) where order_id is not null;
create index job_publications_job_idx on public.job_publications (job_id, published_at desc);
create trigger job_publications_append_only before update or delete on public.job_publications
  for each row execute function app.forbid_mutation();
alter table public.job_publications enable row level security;
grant select on public.job_publications to authenticated;
grant all on public.job_publications to service_role;
create policy job_publications_member_read on public.job_publications for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id and app.can_view_job(j.company_id, j.id, j.created_by)));
create policy job_publications_admin_read on public.job_publications for select to authenticated
  using ((select app.has_permission('payments.read')) or (select app.has_permission('jobs.read')));

-- ---------------- helpers ----------------
create function app.setting_json(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select value from public.app_settings where key = p_key
$$;

create function app.credit_expiry_enforced() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((app.setting_json('credits.expiry_policy') ->> 'enforce')::boolean, false)
$$;

/** Credits a company can use now (unexpired lots only). */
create function app.company_credit_balance(p_company uuid) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(credits_remaining), 0)::int from public.post_credits
  where company_id = p_company and credits_remaining > 0 and (expires_at is null or expires_at > now())
$$;

/**
 * Prices order lines from package data only. Mirrors priceOrder() in packages/shared/src/money.ts
 * (parity-tested): tax once on the subtotal, rounded half-up; exclusive adds tax, inclusive extracts it.
 * p_lines: [{"code": "standard_post", "quantity": 1}, …]
 */
create function app.price_lines(p_lines jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_line jsonb;
  v_pkg public.packages;
  v_pkgs public.packages[] := '{}';
  v_qtys int[] := '{}';
  v_out jsonb := '[]'::jsonb;
  v_sub bigint := 0;
  v_tax bigint;
  i int;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty_order');
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_pkg := null;
    if jsonb_typeof(v_line) = 'object' then
      select * into v_pkg from public.packages where code = v_line ->> 'code';
    end if;
    if v_pkg.id is null then
      return jsonb_build_object('ok', false, 'error', 'unknown_package');
    end if;
    -- BRL-10: the candidate database is never sellable.
    if not v_pkg.is_purchasable or not v_pkg.is_active or v_pkg.kind = 'candidate_database' then
      return jsonb_build_object('ok', false, 'error', 'not_purchasable');
    end if;
    if coalesce(v_line ->> 'quantity', '') !~ '^[0-9]{1,2}$'
       or (v_line ->> 'quantity')::int not between 1 and 10 then
      return jsonb_build_object('ok', false, 'error', 'invalid_quantity');
    end if;
    v_pkgs := v_pkgs || v_pkg;
    v_qtys := v_qtys || (v_line ->> 'quantity')::int;
  end loop;
  for i in 1 .. cardinality(v_pkgs) loop
    if v_pkgs[i].tax_mode <> v_pkgs[1].tax_mode or v_pkgs[i].tax_rate_bps <> v_pkgs[1].tax_rate_bps then
      return jsonb_build_object('ok', false, 'error', 'mixed_tax');
    end if;
  end loop;
  for i in 1 .. cardinality(v_pkgs) loop
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'package_id', v_pkgs[i].id, 'code', v_pkgs[i].code, 'kind', v_pkgs[i].kind, 'quantity', v_qtys[i],
      'unit_price_paise', v_pkgs[i].price_paise, 'line_total_paise', v_pkgs[i].price_paise * v_qtys[i],
      'snapshot', jsonb_build_object(
        'code', v_pkgs[i].code, 'kind', v_pkgs[i].kind, 'name_en', v_pkgs[i].name_en, 'name_te', v_pkgs[i].name_te,
        'price_paise', v_pkgs[i].price_paise, 'tax_mode', v_pkgs[i].tax_mode, 'tax_rate_bps', v_pkgs[i].tax_rate_bps,
        'validity_days', v_pkgs[i].validity_days, 'featured_days', v_pkgs[i].featured_days,
        'credits', v_pkgs[i].credits, 'credit_validity_days', v_pkgs[i].credit_validity_days)));
    v_sub := v_sub + v_pkgs[i].price_paise * v_qtys[i];
  end loop;
  if v_pkgs[1].tax_mode = 'exclusive' then
    v_tax := (2 * v_sub * v_pkgs[1].tax_rate_bps + 10000) / 20000;
    return jsonb_build_object('ok', true, 'lines', v_out, 'subtotal_paise', v_sub, 'tax_paise', v_tax,
      'total_paise', v_sub + v_tax, 'tax_mode', v_pkgs[1].tax_mode, 'tax_rate_bps', v_pkgs[1].tax_rate_bps);
  end if;
  v_tax := (2 * v_sub * v_pkgs[1].tax_rate_bps + (10000 + v_pkgs[1].tax_rate_bps))
           / (2 * (10000 + v_pkgs[1].tax_rate_bps));
  return jsonb_build_object('ok', true, 'lines', v_out, 'subtotal_paise', v_sub, 'tax_paise', v_tax,
    'total_paise', v_sub, 'tax_mode', v_pkgs[1].tax_mode, 'tax_rate_bps', v_pkgs[1].tax_rate_bps);
end $$;

/** Order line kinds, e.g. {single_post, featured_addon}. */
create function app.order_kinds(p_order uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(oi.package_snapshot ->> 'kind' order by oi.package_snapshot ->> 'kind'), '{}')
  from public.order_items oi where oi.order_id = p_order
$$;

/** Moves a job's status as the system (payment server), recording a reason code in its history. */
create function app.system_job_status(p_job uuid, p_to public.job_status, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('samarth.actor_kind', 'system', true);
  perform set_config('samarth.reason_code', coalesce(p_reason, ''), true);
  update public.jobs set status = p_to where id = p_job and status is distinct from p_to;
  perform set_config('samarth.actor_kind', '', true);
  perform set_config('samarth.reason_code', '', true);
end $$;

/**
 * Puts a job live for p_validity days (capped by the end of its deadline day, IST) and records the
 * publication. Callers hold the job row lock and have checked status and readiness.
 */
create function app.publish_job(
  p_job uuid, p_validity int, p_source text, p_order uuid, p_lot uuid, p_by uuid
) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs;
begin
  perform set_config('samarth.actor_kind', 'system', true);
  perform set_config('samarth.reason_code', 'published', true);
  update public.jobs
  set status = 'active',
      published_at = now(),
      validity_ends_at = now() + make_interval(days => p_validity),
      expires_at = least(now() + make_interval(days => p_validity), app.deadline_end(application_deadline)),
      featured_until = null,
      closed_reason_code = null
  where id = p_job
  returning * into v_job;
  perform set_config('samarth.actor_kind', '', true);
  perform set_config('samarth.reason_code', '', true);
  insert into public.job_publications (job_id, company_id, source, order_id, post_credit_id, published_by, expires_at)
  values (p_job, v_job.company_id, p_source, p_order, p_lot, p_by, v_job.expires_at);
  perform app.write_audit('job.published', 'jobs', p_job::text, null,
    jsonb_build_object('source', p_source, 'order_id', p_order, 'post_credit_id', p_lot, 'expires_at', v_job.expires_at));
  perform app.track_server('job_published', coalesce(p_by, v_job.created_by),
    jsonb_build_object('job_id', p_job, 'package_code', case p_source when 'credit' then 'credit' else 'order' end));
  return v_job.expires_at;
end $$;

/** Takes one credit from a lot for a job (caller holds the job lock). Returns the new company balance. */
create function app.consume_credit(p_lot uuid, p_job uuid, p_order uuid, p_by uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_lot public.post_credits;
  v_balance int;
begin
  update public.post_credits set credits_remaining = credits_remaining - 1
  where id = p_lot and credits_remaining > 0
  returning * into v_lot;
  if v_lot.id is null then
    raise exception 'no credit left in lot' using errcode = 'check_violation';
  end if;
  v_balance := app.company_credit_balance(v_lot.company_id);
  insert into public.credit_ledger (post_credit_id, job_id, order_id, delta, reason, actor_id, balance_after)
  values (p_lot, p_job, p_order, -1, 'publish', p_by, v_balance);
  return v_balance;
end $$;

/** Expires one unpaid order and returns its job to draft (idempotent). */
create function app.expire_order(p_order uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
begin
  update public.orders set status = 'expired'
  where id = p_order and status in ('created', 'pending') and expires_at <= now()
  returning * into v_order;
  if v_order.id is null then
    return false;
  end if;
  if v_order.job_id is not null then
    -- Only the order that put the job into payment_pending can take it back out.
    if not exists (select 1 from public.orders o where o.job_id = v_order.job_id and o.id <> v_order.id
                   and o.status in ('created', 'pending')) then
      perform app.system_job_status(v_order.job_id, 'draft', 'payment_expired')
      from public.jobs j where j.id = v_order.job_id and j.status = 'payment_pending';
    end if;
  end if;
  perform app.write_audit('order.expired', 'orders', p_order::text, jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'expired'));
  return true;
end $$;

/** Scheduled: expires every unpaid order past its window (D-52). Idempotent. */
create function app.expire_stale_orders() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_count int := 0;
begin
  for v_id in select id from public.orders where status in ('created', 'pending') and expires_at <= now()
              order by expires_at for update skip locked loop
    if app.expire_order(v_id) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end $$;

-- ---------------- fulfilment ----------------
/**
 * Delivers a paid order exactly once: grants bundle credits, publishes the order's job (with the
 * standard post, or one of the bundle's own credits) and applies the featured add-on. Steps that
 * cannot be delivered are recorded on the order (paid_unfulfilled) for finance review; nothing is
 * refunded automatically.
 */
create function app.fulfil_order(p_order uuid) returns jsonb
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
            case when app.credit_expiry_enforced()
                 then now() + make_interval(days => (v_bundle ->> 'credit_validity_days')::int) end)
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
    elsif v_job.status not in ('draft', 'payment_pending', 'closed', 'expired') then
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

  -- 3. Featured add-on: only on a live listing, never beyond its expiry (featured_within_listing).
  if v_featured is not null then
    select * into v_job from public.jobs where id = v_order.job_id;
    if v_job.id is not null and v_job.status in ('active', 'paused') and v_job.expires_at > now() then
      update public.jobs
      set featured_until = least(greatest(coalesce(featured_until, now()), now())
                                 + make_interval(days => (v_featured ->> 'featured_days')::int), expires_at)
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

-- ---------------- employer RPCs ----------------
/**
 * Creates an order for a job (publish, optionally featured; or featured for a live job) or for a
 * bundle. Prices come from packages; the client sends codes only. Idempotent on p_idempotency.
 * Paying needs billing.purchase; an order that publishes also needs jobs.publish on the job.
 */
create function public.create_checkout(p_job uuid, p_lines jsonb, p_idempotency uuid) returns jsonb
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
    if v_publish then
      if v_job.status not in ('draft', 'closed', 'expired') then
        return jsonb_build_object('ok', false, 'error', 'invalid_state');
      end if;
      if app.job_errors(to_jsonb(v_job), true) <> '{}'::jsonb then
        return jsonb_build_object('ok', false, 'error', 'not_ready', 'fields', app.job_errors(to_jsonb(v_job), true));
      end if;
      if v_featured and app.deadline_end(v_job.application_deadline) < now() + make_interval(days => v_featured_days) then
        return jsonb_build_object('ok', false, 'error', 'featured_too_short');
      end if;
    else
      -- Featured only: the listing must be live for the whole featured period.
      if v_job.status not in ('active', 'paused') then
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

/** Cancels the caller's unpaid order and returns its job to draft. Not while a payment is confirming. */
create function public.cancel_checkout(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null or not (v_order.created_by = v_uid or app.has_company_permission(v_order.company_id, 'billing.purchase')) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_order.status not in ('created', 'pending') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if exists (select 1 from public.payment_transactions t where t.order_id = p_order and t.status = 'authorized') then
    return jsonb_build_object('ok', false, 'error', 'payment_in_progress');
  end if;
  update public.orders set status = 'cancelled' where id = p_order;
  if v_order.job_id is not null then
    perform app.system_job_status(v_order.job_id, 'draft', 'checkout_cancelled')
    from public.jobs j where j.id = v_order.job_id and j.status = 'payment_pending';
  end if;
  perform app.write_audit('order.cancelled', 'orders', p_order::text, jsonb_build_object('status', v_order.status),
    jsonb_build_object('status', 'cancelled'));
  return jsonb_build_object('ok', true);
end $$;

/**
 * Publishes a ready job with one of the company's posting credits (jobs.publish; credits are shared
 * by the company). The job row lock and the status check make a repeated call a no-op, so a credit
 * is never taken twice for one publication.
 */
create function public.publish_with_credit(p_job uuid) returns jsonb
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
  if v_job.status not in ('draft', 'closed', 'expired') then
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

/** Everything the checkout page needs for one job. */
create function public.employer_checkout(p_job uuid) returns jsonb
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
    'open_order', case when v_open.id is null then null
                       else jsonb_build_object('id', v_open.id, 'order_number', v_open.order_number) end,
    'can', jsonb_build_object(
      'manage', app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by),
      'publish', app.has_company_permission(v_job.company_id, 'jobs.publish'),
      'purchase', app.has_company_permission(v_job.company_id, 'billing.purchase')));
end $$;

/** Order, lines, payment attempts and receipt data (billing.view, or the person who placed it). */
create function public.employer_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_order public.orders;
  v_company public.companies;
begin
  select * into v_order from public.orders where id = p_order;
  if v_order.id is null or not (
       app.has_company_permission(v_order.company_id, 'billing.view', true)
       or (v_order.created_by = v_uid and v_order.company_id in (select app.my_company_ids()))) then
    return null;
  end if;
  select * into v_company from public.companies where id = v_order.company_id;
  return jsonb_build_object(
    'order', jsonb_build_object('id', v_order.id, 'order_number', v_order.order_number, 'status', v_order.status,
      'subtotal_paise', v_order.subtotal_paise, 'tax_paise', v_order.tax_paise, 'total_paise', v_order.total_paise,
      'tax_mode', v_order.tax_mode, 'tax_rate_bps', v_order.tax_rate_bps, 'currency', v_order.currency,
      'created_at', v_order.created_at, 'paid_at', v_order.paid_at, 'expires_at', v_order.expires_at,
      'fulfilment_status', v_order.fulfilment_status, 'exception_state', v_order.exception_state,
      'created_by_name', (select ep.full_name from public.employer_profiles ep where ep.user_id = v_order.created_by)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('code', oi.package_snapshot ->> 'code',
        'kind', oi.package_snapshot ->> 'kind', 'name_en', oi.package_snapshot ->> 'name_en',
        'name_te', oi.package_snapshot ->> 'name_te', 'quantity', oi.quantity,
        'unit_price_paise', oi.unit_price_paise, 'line_total_paise', oi.line_total_paise,
        'validity_days', (oi.package_snapshot ->> 'validity_days')::int,
        'featured_days', (oi.package_snapshot ->> 'featured_days')::int,
        'credits', (oi.package_snapshot ->> 'credits')::int) order by oi.package_snapshot ->> 'kind')
      from public.order_items oi where oi.order_id = p_order), '[]'::jsonb),
    'payment', (select jsonb_build_object('provider', t.provider, 'status', t.status, 'method', t.method,
        'payment_ref', t.provider_payment_id, 'error_code', t.error_code, 'error_reason', t.error_reason,
        'updated_at', t.updated_at)
      from public.payment_transactions t where t.order_id = p_order order by t.created_at desc limit 1),
    'job', (select jsonb_build_object('id', j.id, 'title', j.title, 'status', j.status, 'expires_at', j.expires_at,
        'featured_until', j.featured_until)
      from public.jobs j where j.id = v_order.job_id),
    'credits', (select jsonb_build_object('total', pc.credits_total, 'remaining', pc.credits_remaining,
        'expires_at', pc.expires_at) from public.post_credits pc where pc.order_id = p_order),
    'company', jsonb_build_object('name', v_company.name, 'legal_name', v_company.legal_name,
      'address_line', v_company.address_line, 'pincode', v_company.pincode, 'gstin', v_company.gstin,
      'locality', (select l.name_en from public.localities l where l.id = v_company.locality_id)),
    'can', jsonb_build_object(
      'pay', v_order.status in ('created', 'pending') and v_order.expires_at > now()
             and app.has_company_permission(v_order.company_id, 'billing.purchase'),
      'cancel', v_order.status in ('created', 'pending')
             and (v_order.created_by = v_uid or app.has_company_permission(v_order.company_id, 'billing.purchase'))));
end $$;

/** Billing overview: credits (purchased, used, remaining), ledger, orders, price list, pending policies. */
create function public.employer_billing() returns jsonb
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
      'expiry_enforced', app.credit_expiry_enforced()),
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

-- ---------------- payment server RPCs (service role only) ----------------
/** Order and latest payment attempt, for the payment server before it opens a checkout. */
create function public.payment_order_state(p_order uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status,
    'total_paise', o.total_paise, 'currency', o.currency, 'expires_at', o.expires_at,
    'txn', (select jsonb_build_object('provider', t.provider, 'provider_order_id', t.provider_order_id,
              'status', t.status, 'amount_paise', t.amount_paise, 'provider_payment_id', t.provider_payment_id)
            from public.payment_transactions t where t.order_id = o.id order by t.created_at desc limit 1))
  from public.orders o where o.id = p_order
$$;

/** Records the provider order the payment server created for our order (one per provider). */
create function public.payment_attach_provider_order(
  p_order uuid, p_provider text, p_provider_order_id text, p_amount bigint
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_txn public.payment_transactions;
begin
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_order.status not in ('created', 'pending') then
    return jsonb_build_object('ok', false, 'error', 'not_payable');
  end if;
  if v_order.expires_at <= now() then
    perform app.expire_order(p_order);
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;
  if p_amount is distinct from v_order.total_paise then
    return jsonb_build_object('ok', false, 'error', 'amount_mismatch');
  end if;
  select * into v_txn from public.payment_transactions where order_id = p_order and provider = p_provider
  order by created_at desc limit 1;
  if v_txn.id is null then
    insert into public.payment_transactions (order_id, provider, provider_order_id, amount_paise, status_history)
    values (p_order, p_provider, p_provider_order_id, p_amount,
            jsonb_build_array(jsonb_build_object('status', 'created', 'at', now())))
    returning * into v_txn;
    update public.orders set status = 'pending' where id = p_order and status = 'created';
    perform app.write_audit('payment.provider_order_created', 'orders', p_order::text, null,
      jsonb_build_object('provider', p_provider, 'provider_order_id', p_provider_order_id, 'amount_paise', p_amount));
  end if;
  return jsonb_build_object('ok', true, 'provider_order_id', v_txn.provider_order_id, 'amount_paise', v_txn.amount_paise);
end $$;

/**
 * Checkout callback whose signature the payment server has verified. Records the attempt only: the
 * order is marked paid, and the job published, by the verified webhook (never by the redirect).
 */
create function public.payment_record_callback(p_provider text, p_provider_order_id text, p_payment_id text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_txn public.payment_transactions;
begin
  select * into v_txn from public.payment_transactions
  where provider = p_provider and provider_order_id = p_provider_order_id for update;
  if v_txn.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_txn.status in ('created', 'failed') then
    update public.payment_transactions
    set status = 'authorized', provider_payment_id = p_payment_id, signature_verified = true,
        error_code = null, error_reason = null,
        status_history = status_history || jsonb_build_array(jsonb_build_object('status', 'authorized',
          'source', 'callback', 'payment_id', p_payment_id, 'at', now()))
    where id = v_txn.id;
    perform app.write_audit('payment.callback_verified', 'orders', v_txn.order_id::text, null,
      jsonb_build_object('provider', p_provider, 'payment_id', p_payment_id));
  end if;
  return jsonb_build_object('ok', true, 'order_id', v_txn.order_id,
    'order_status', (select status from public.orders where id = v_txn.order_id));
end $$;

/**
 * Applies one verified provider webhook event, exactly once per (provider, event id).
 * p_payment: {id, order_id, amount, currency, status, method, error_code, error_reason}.
 *  - captured / order.paid with the exact amount → order paid, then fulfilled
 *  - wrong amount or currency → amount_mismatch exception; nothing delivered
 *  - a second, different captured payment → duplicate_payment exception (finance review, no auto refund)
 *  - failed → attempt marked failed; the order stays payable until it expires
 */
create function public.payment_process_event(
  p_provider text, p_event_id text, p_event_type text, p_payload jsonb, p_payment jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_event uuid;
  v_txn public.payment_transactions;
  v_order public.orders;
  v_pay_id text := p_payment ->> 'id';
  v_amount bigint;
  v_late boolean;
  v_fulfil jsonb;
  v_result text;
begin
  insert into public.payment_events (provider, provider_event_id, event_type, payload_redacted, signature_valid)
  values (p_provider, p_event_id, p_event_type, coalesce(p_payload, '{}'::jsonb), true)
  on conflict (provider, provider_event_id) do nothing
  returning id into v_event;
  if v_event is null then
    return jsonb_build_object('ok', true, 'result', 'duplicate_event');
  end if;
  perform set_config('samarth.actor_kind', 'system', true);

  select * into v_txn from public.payment_transactions
  where provider = p_provider and provider_order_id = p_payment ->> 'order_id' for update;
  if v_txn.id is null or p_event_type not in ('payment.captured', 'order.paid', 'payment.failed') then
    update public.payment_events set processing_status = 'ignored', processed_at = now(),
      error = case when v_txn.id is null then 'unknown_order' else 'unhandled_event' end
    where id = v_event;
    return jsonb_build_object('ok', true, 'result', case when v_txn.id is null then 'unknown_order' else 'ignored' end);
  end if;
  select * into v_order from public.orders where id = v_txn.order_id for update;
  v_amount := case when coalesce(p_payment ->> 'amount', '') ~ '^[0-9]{1,12}$' then (p_payment ->> 'amount')::bigint end;

  if p_event_type = 'payment.failed' then
    if v_txn.status = 'captured'
       or (v_txn.status = 'authorized' and v_txn.provider_payment_id is distinct from v_pay_id) then
      v_result := 'stale_failure';
    else
      update public.payment_transactions
      set status = 'failed', provider_payment_id = coalesce(v_pay_id, provider_payment_id),
          error_code = left(p_payment ->> 'error_code', 100), error_reason = left(p_payment ->> 'error_reason', 200),
          method = coalesce(left(p_payment ->> 'method', 30), method),
          status_history = status_history || jsonb_build_array(jsonb_build_object('status', 'failed',
            'payment_id', v_pay_id, 'error_code', p_payment ->> 'error_code', 'at', now()))
      where id = v_txn.id;
      perform app.write_audit('payment.failed', 'orders', v_order.id::text, null,
        jsonb_build_object('payment_id', v_pay_id, 'error_code', p_payment ->> 'error_code'));
      perform app.track_server('payment_failed', v_order.created_by, jsonb_build_object('order_id', v_order.id,
        'provider', p_provider, 'amount_paise', v_order.total_paise, 'error_code', p_payment ->> 'error_code'));
      perform app.notify(v_order.created_by, 'payment_failed', jsonb_build_object('order_number', v_order.order_number),
        '/billing/orders/' || v_order.id, 'payment_failed:' || v_order.id || ':' || coalesce(v_pay_id, p_event_id));
      v_result := 'failed';
    end if;
  elsif v_amount is distinct from v_txn.amount_paise or upper(coalesce(p_payment ->> 'currency', '')) <> v_order.currency then
    update public.orders set exception_state = 'amount_mismatch' where id = v_order.id and exception_state = 'none';
    update public.payment_transactions
    set status_history = status_history || jsonb_build_array(jsonb_build_object('status', 'amount_mismatch',
      'payment_id', v_pay_id, 'amount', p_payment ->> 'amount', 'currency', p_payment ->> 'currency', 'at', now()))
    where id = v_txn.id;
    perform app.write_audit('payment.amount_mismatch', 'orders', v_order.id::text,
      jsonb_build_object('expected_paise', v_txn.amount_paise),
      jsonb_build_object('received', p_payment ->> 'amount', 'currency', p_payment ->> 'currency', 'payment_id', v_pay_id));
    v_result := 'amount_mismatch';
  elsif v_txn.status = 'captured' then
    if v_txn.provider_payment_id = v_pay_id then
      v_result := 'already_captured';
    else
      update public.orders set exception_state = 'duplicate_payment' where id = v_order.id;
      update public.payment_transactions
      set status_history = status_history || jsonb_build_array(jsonb_build_object('status', 'duplicate_capture',
        'payment_id', v_pay_id, 'at', now()))
      where id = v_txn.id;
      perform app.write_audit('payment.duplicate', 'orders', v_order.id::text, null,
        jsonb_build_object('payment_id', v_pay_id, 'first_payment_id', v_txn.provider_payment_id));
      v_result := 'duplicate_payment';
    end if;
  else
    v_late := v_order.status in ('expired', 'cancelled');
    update public.payment_transactions
    set status = 'captured', provider_payment_id = v_pay_id, method = left(p_payment ->> 'method', 30),
        error_code = null, error_reason = null,
        status_history = status_history || jsonb_build_array(jsonb_build_object('status', 'captured',
          'payment_id', v_pay_id, 'at', now()))
    where id = v_txn.id;
    update public.orders set status = 'paid', paid_at = now() where id = v_order.id;
    perform app.write_audit('order.paid', 'orders', v_order.id::text, jsonb_build_object('status', v_order.status),
      jsonb_build_object('status', 'paid', 'payment_id', v_pay_id, 'amount_paise', v_amount, 'late', v_late));
    perform app.track_server('payment_succeeded', v_order.created_by,
      jsonb_build_object('order_id', v_order.id, 'provider', p_provider, 'amount_paise', v_amount));
    v_fulfil := app.fulfil_order(v_order.id);
    if not (v_fulfil ->> 'ok')::boolean and v_late then
      update public.orders set exception_state = 'late_payment' where id = v_order.id;
    end if;
    perform app.notify(v_order.created_by,
      case when (v_fulfil ->> 'ok')::boolean then 'payment_confirmed' else 'payment_needs_review' end,
      jsonb_build_object('order_number', v_order.order_number), '/billing/orders/' || v_order.id,
      'payment_paid:' || v_order.id);
    v_result := case when (v_fulfil ->> 'ok')::boolean then 'paid' else 'paid_unfulfilled' end;
  end if;

  update public.payment_events set processing_status = 'processed', processed_at = now(),
    error = case when v_result in ('amount_mismatch', 'duplicate_payment', 'paid_unfulfilled', 'stale_failure')
                 then v_result end
  where id = v_event;
  perform set_config('samarth.actor_kind', '', true);
  return jsonb_build_object('ok', true, 'result', v_result, 'order_id', v_order.id);
end $$;

-- ---------------- admin: configurable catalogue (packages.manage) ----------------
create function public.admin_packages() returns jsonb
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
    'can_manage', app.has_permission('packages.manage'));
end $$;

/**
 * Edits price, GST rate, durations, credits and availability of one package (audited, reason
 * required). Past orders keep their snapshot; the candidate database can never be made purchasable.
 */
create function public.admin_update_package(p_package uuid, p jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.packages;
  v_new public.packages;
  e jsonb := '{}'::jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
  k text;
begin
  if not app.has_permission('packages.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  select * into v_old from public.packages where id = p_package for update;
  if v_old.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_new := v_old;
  if length(v_reason) < 5 then e := e || '{"reason":"required"}'; end if;
  foreach k in array array['price_paise', 'tax_rate_bps', 'validity_days', 'featured_days', 'credits', 'credit_validity_days'] loop
    if p ? k and jsonb_typeof(p -> k) <> 'null' and coalesce(p ->> k, '') !~ '^[0-9]{1,9}$' then
      e := e || jsonb_build_object(k, 'invalid');
    end if;
  end loop;
  if e <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', e);
  end if;
  if p ? 'name_en' then v_new.name_en := btrim(p ->> 'name_en'); end if;
  if p ? 'name_te' then v_new.name_te := nullif(btrim(coalesce(p ->> 'name_te', '')), ''); end if;
  if p ? 'description_en' then v_new.description_en := nullif(btrim(coalesce(p ->> 'description_en', '')), ''); end if;
  if p ? 'description_te' then v_new.description_te := nullif(btrim(coalesce(p ->> 'description_te', '')), ''); end if;
  if p ? 'price_paise' then v_new.price_paise := (p ->> 'price_paise')::bigint; end if;
  if p ? 'tax_rate_bps' then v_new.tax_rate_bps := (p ->> 'tax_rate_bps')::int; end if;
  if p ? 'validity_days' then v_new.validity_days := (p ->> 'validity_days')::int; end if;
  if p ? 'featured_days' then v_new.featured_days := (p ->> 'featured_days')::int; end if;
  if p ? 'credits' then v_new.credits := (p ->> 'credits')::int; end if;
  if p ? 'credit_validity_days' then v_new.credit_validity_days := (p ->> 'credit_validity_days')::int; end if;
  if p ? 'is_active' then v_new.is_active := coalesce((p ->> 'is_active')::boolean, false); end if;
  if p ? 'is_purchasable' then v_new.is_purchasable := coalesce((p ->> 'is_purchasable')::boolean, false); end if;

  if v_new.name_en is null or length(v_new.name_en) not between 3 and 80 then e := e || '{"name_en":"too_short"}'; end if;
  if length(coalesce(v_new.name_te, '')) > 80 then e := e || '{"name_te":"too_long"}'; end if;
  if length(coalesce(v_new.description_en, '')) > 300 then e := e || '{"description_en":"too_long"}'; end if;
  if length(coalesce(v_new.description_te, '')) > 300 then e := e || '{"description_te":"too_long"}'; end if;
  if v_new.kind = 'candidate_database' and (v_new.is_purchasable or v_new.price_paise <> v_old.price_paise) then
    e := e || '{"is_purchasable":"not_allowed"}';
  end if;
  if v_new.kind <> 'candidate_database' then
    if v_new.price_paise not between 100 and 10000000 then e := e || '{"price_paise":"range"}'; end if;
    if v_new.tax_rate_bps not between 0 and 2800 then e := e || '{"tax_rate_bps":"range"}'; end if;
  end if;
  if v_new.kind in ('single_post', 'bundle') and coalesce(v_new.validity_days, 0) not between 1 and 365 then
    e := e || '{"validity_days":"range"}';
  end if;
  if v_new.kind = 'featured_addon' and coalesce(v_new.featured_days, 0) not between 1 and 90 then
    e := e || '{"featured_days":"range"}';
  end if;
  if v_new.kind = 'bundle' and coalesce(v_new.credits, 0) not between 2 and 100 then e := e || '{"credits":"range"}'; end if;
  if v_new.kind = 'bundle' and coalesce(v_new.credit_validity_days, 0) not between 1 and 1095 then
    e := e || '{"credit_validity_days":"range"}';
  end if;
  if v_new.is_purchasable and not v_new.is_active and not e ? 'is_purchasable' then
    e := e || '{"is_purchasable":"inactive"}';
  end if;
  if e <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', e);
  end if;

  perform set_config('samarth.reason', v_reason, true);
  update public.packages
  set name_en = v_new.name_en, name_te = v_new.name_te, description_en = v_new.description_en,
      description_te = v_new.description_te, price_paise = v_new.price_paise, tax_rate_bps = v_new.tax_rate_bps,
      validity_days = v_new.validity_days, featured_days = v_new.featured_days, credits = v_new.credits,
      credit_validity_days = v_new.credit_validity_days, is_active = v_new.is_active,
      is_purchasable = v_new.is_purchasable, updated_by = auth.uid()
  where id = p_package
  returning * into v_new;
  perform app.write_audit('package.updated', 'packages', p_package::text,
    to_jsonb(v_old) - 'created_at' - 'updated_at' - 'updated_by',
    to_jsonb(v_new) - 'created_at' - 'updated_at' - 'updated_by');
  perform set_config('samarth.reason', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- schedule ----------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('samarth-expire-orders', '*/5 * * * *', 'select app.expire_stale_orders()');
  end if;
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.setting_json(text), app.credit_expiry_enforced(), app.company_credit_balance(uuid),
  app.price_lines(jsonb), app.order_kinds(uuid), app.system_job_status(uuid, public.job_status, text),
  app.publish_job(uuid, int, text, uuid, uuid, uuid), app.consume_credit(uuid, uuid, uuid, uuid),
  app.expire_order(uuid), app.expire_stale_orders(), app.fulfil_order(uuid)
  from public, anon, authenticated;
revoke execute on function public.create_checkout(uuid, jsonb, uuid), public.cancel_checkout(uuid),
  public.publish_with_credit(uuid), public.employer_checkout(uuid), public.employer_order(uuid),
  public.employer_billing(), public.admin_packages(), public.admin_update_package(uuid, jsonb, text)
  from public, anon;
grant execute on function public.create_checkout(uuid, jsonb, uuid), public.cancel_checkout(uuid),
  public.publish_with_credit(uuid), public.employer_checkout(uuid), public.employer_order(uuid),
  public.employer_billing(), public.admin_packages(), public.admin_update_package(uuid, jsonb, text)
  to authenticated;
-- Money is recorded only by the payment server (service role), after it verified the provider signature.
revoke execute on function public.payment_order_state(uuid), public.payment_attach_provider_order(uuid, text, text, bigint),
  public.payment_record_callback(text, text, text), public.payment_process_event(text, text, text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.payment_order_state(uuid), public.payment_attach_provider_order(uuid, text, text, bigint),
  public.payment_record_callback(text, text, text), public.payment_process_event(text, text, text, jsonb, jsonb)
  to service_role;
grant execute on all functions in schema app to service_role;
