-- Employee S7: Samarth Rewards (brief §9, D-67, D-74).
--
-- Rules (all amounts and limits in app_settings, all arithmetic here, never in the app):
--   * A referral is eligible when the referred candidate (OTP-verified by sign-up) completes the
--     mandatory profile. Clicks, installs and sign-ups alone earn nothing.
--   * Each eligible referral credits amount_per_referral (₹20) to the referrer's PENDING value.
--   * Every block_size (5) eligible referrals unlock one block (₹100) once the newest referral in the
--     block has passed the hold period (7 days).
--   * Fraud checks hold a referral for admin review instead of crediting it: a burst of eligible
--     referrals in 24 hours, a cluster of referees in one PIN code within 7 days, or the monthly cap.
--   * Payout = request (UPI ID only) → finance approval → manual payment outside the app → admin
--     marks it paid with a reference. Nothing transfers money automatically.
-- The reward ledger is append-only and is the source of truth for every balance.

insert into public.app_settings (key, value, is_public, description) values
  ('rewards.hold_days', '7', true, 'Days a completed block of referrals waits before it unlocks (D-67)'),
  ('rewards.min_payout', '100', true, 'Smallest payout a candidate can request, in rupees'),
  ('rewards.monthly_cap', '50', false,
   'Eligible referrals per referrer per calendar month (India time) that earn automatically; more are held for review'),
  ('rewards.burst_limit', '5', false,
   'Eligible referrals of one referrer within 24 hours before further ones are held for review'),
  ('rewards.cluster_limit', '4', false,
   'Eligible referees of one referrer in the same PIN code within 7 days before further ones are held for review')
on conflict (key) do nothing;

-- Finance (and super admins) run the payout queue and review referral flags.
insert into public.admin_role_permissions (admin_role, permission) values
  ('super_admin', 'rewards.manage'), ('finance', 'rewards.manage')
on conflict do nothing;

alter table public.referral_codes add column share_count int not null default 0;

create type public.reward_entry_type as enum (
  'referral_earned', 'block_unlocked', 'payout_requested', 'payout_rejected', 'payout_paid'
);
create type public.payout_status as enum ('requested', 'approved', 'rejected', 'paid');
create type public.referral_flag_status as enum ('open', 'cleared', 'confirmed');

create table public.payout_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.candidate_profiles (user_id),
  amount int not null check (amount > 0),
  -- Visible only to rewards.manage admins and, masked, to the candidate (D-67).
  upi_id text not null check (upi_id ~ '^[a-z0-9._-]{2,128}@[a-z][a-z0-9]{1,63}$'),
  status public.payout_status not null default 'requested',
  requested_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 500),
  paid_reference text check (paid_reference is null or length(btrim(paid_reference)) between 1 and 100),
  paid_by uuid,
  paid_at timestamptz,
  updated_at timestamptz not null default now()
);
-- One open request at a time per candidate.
create unique index payout_requests_one_open on public.payout_requests (user_id)
  where status in ('requested', 'approved');
create index payout_requests_status_idx on public.payout_requests (status, requested_at);
create trigger payout_requests_touch before update on public.payout_requests
  for each row execute function app.touch_updated_at();

create function app.enforce_payout_transition() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id <> old.user_id or new.amount <> old.amount or new.upi_id <> old.upi_id
     or new.requested_at <> old.requested_at then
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
create trigger payout_requests_transition before update on public.payout_requests
  for each row execute function app.enforce_payout_transition();

create table public.reward_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.candidate_profiles (user_id),
  entry_type public.reward_entry_type not null,
  amount int not null check (amount > 0),
  -- No foreign key: the ledger must outlive a referee's account (it is append-only).
  referee_id uuid,
  block_no int check (block_no is null or block_no > 0),
  payout_request_id uuid references public.payout_requests (id),
  note text check (note is null or length(note) <= 500),
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint reward_ledger_shape check (
    (entry_type = 'referral_earned' and referee_id is not null)
    or (entry_type = 'block_unlocked' and block_no is not null)
    or (entry_type in ('payout_requested', 'payout_rejected', 'payout_paid') and payout_request_id is not null)
  )
);
-- No duplicate crediting: one credit per referee, one unlock per block, one entry per payout step.
create unique index reward_ledger_one_credit_per_referee on public.reward_ledger (referee_id)
  where entry_type = 'referral_earned';
create unique index reward_ledger_one_unlock_per_block on public.reward_ledger (user_id, block_no)
  where entry_type = 'block_unlocked';
create unique index reward_ledger_one_entry_per_payout_step on public.reward_ledger (payout_request_id, entry_type)
  where payout_request_id is not null;
create index reward_ledger_user_idx on public.reward_ledger (user_id, created_at);
create trigger reward_ledger_append_only before update or delete on public.reward_ledger
  for each row execute function app.forbid_mutation();

create table public.referral_flags (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.candidate_profiles (user_id),
  referee_id uuid not null unique,
  kind text not null check (kind in ('burst', 'cluster', 'monthly_cap')),
  details jsonb not null default '{}'::jsonb,
  status public.referral_flag_status not null default 'open',
  created_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text check (review_note is null or length(review_note) <= 500)
);
create index referral_flags_status_idx on public.referral_flags (status, created_at);

-- RPC-only: no client reads or writes on any rewards table.
alter table public.payout_requests enable row level security;
alter table public.reward_ledger enable row level security;
alter table public.referral_flags enable row level security;
revoke all on public.payout_requests, public.reward_ledger, public.referral_flags from anon, authenticated;
grant all on public.payout_requests, public.reward_ledger, public.referral_flags to service_role;

-- ---------------- helpers ----------------
create function app.setting_int(p_key text, p_default int) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::int from public.app_settings where key = p_key), p_default)
$$;

/** Balances from the ledger: pending, available, in review (requested), paid, earned. */
create function app.reward_balances(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'earned', e, 'pending', e - u, 'available', u - r + x, 'in_review', r - x - p, 'paid', p)
  from (
    select
      coalesce(sum(amount) filter (where entry_type = 'referral_earned'), 0) as e,
      coalesce(sum(amount) filter (where entry_type = 'block_unlocked'), 0) as u,
      coalesce(sum(amount) filter (where entry_type = 'payout_requested'), 0) as r,
      coalesce(sum(amount) filter (where entry_type = 'payout_rejected'), 0) as x,
      coalesce(sum(amount) filter (where entry_type = 'payout_paid'), 0) as p
    from public.reward_ledger where user_id = p_user
  ) s
$$;

/**
 * Unlocks every complete block whose newest referral has passed the hold period. A block's amount
 * is the sum of its credits, so pending + unlocked always equals earned. Idempotent.
 */
create function app.unlock_reward_blocks(p_user uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_size int := greatest(app.setting_int('rewards.block_size', 5), 1);
  v_hold int := app.setting_int('rewards.hold_days', 7);
  v_credits int;
  v_done int;
  v_newest timestamptz;
  v_amount int;
  v_unlocked int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('rewards:' || p_user::text));
  select count(*) into v_credits from public.reward_ledger
  where user_id = p_user and entry_type = 'referral_earned';
  select coalesce(max(block_no), 0) into v_done from public.reward_ledger
  where user_id = p_user and entry_type = 'block_unlocked';
  for k in (v_done + 1)..(v_credits / v_size) loop
    select max(c.created_at), sum(c.amount) into v_newest, v_amount
    from (
      select created_at, amount from public.reward_ledger
      where user_id = p_user and entry_type = 'referral_earned'
      order by created_at, id
      offset (k - 1) * v_size limit v_size
    ) c;
    exit when v_newest > now() - make_interval(days => v_hold);
    insert into public.reward_ledger (user_id, entry_type, amount, block_no)
    values (p_user, 'block_unlocked', v_amount, k)
    on conflict (user_id, block_no) where entry_type = 'block_unlocked' do nothing;
    v_unlocked := v_unlocked + 1;
  end loop;
  return v_unlocked;
end $$;

create function app.unlock_all_reward_blocks() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_total int := 0;
begin
  for v_user in select distinct user_id from public.reward_ledger where entry_type = 'referral_earned' loop
    v_total := v_total + app.unlock_reward_blocks(v_user);
  end loop;
  return v_total;
end $$;

/** Credits one eligible referral (once) and unlocks any block it completes. */
create function app.credit_referral(p_referrer uuid, p_referee uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.reward_ledger (user_id, entry_type, amount, referee_id, note, created_by)
  values (p_referrer, 'referral_earned', app.setting_int('rewards.amount_per_referral', 20), p_referee, p_note,
          auth.uid())
  on conflict (referee_id) where entry_type = 'referral_earned' do nothing;
  perform app.unlock_reward_blocks(p_referrer);
end $$;

/**
 * Decides a pending referral once the referee's mandatory profile is complete: eligible (credited),
 * held for review (flagged), or rejected when the referrer is no longer active. Idempotent.
 */
create function app.evaluate_referral(p_referee uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_a public.referral_attributions;
  v_pin text;
  v_reason text;
  v_count int;
begin
  select * into v_a from public.referral_attributions where referee_id = p_referee for update;
  if not found or v_a.status <> 'pending' or not app.is_profile_complete(p_referee) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('rewards:' || v_a.referrer_id::text));
  if not exists (
    select 1 from public.profiles where user_id = v_a.referrer_id and account_status = 'active'
  ) then
    update public.referral_attributions set status = 'rejected', status_reason = 'referrer_inactive'
    where referee_id = p_referee;
    return;
  end if;

  select pincode into v_pin from public.candidate_profiles where user_id = p_referee;
  select count(*) into v_count from public.referral_attributions
  where referrer_id = v_a.referrer_id and status in ('eligible', 'held')
    and eligible_at > now() - interval '24 hours';
  if v_count >= app.setting_int('rewards.burst_limit', 5) then
    v_reason := 'burst';
  end if;
  if v_reason is null and v_pin is not null then
    select count(*) into v_count from public.referral_attributions a
    join public.candidate_profiles p on p.user_id = a.referee_id
    where a.referrer_id = v_a.referrer_id and a.status in ('eligible', 'held')
      and a.eligible_at > now() - interval '7 days' and p.pincode = v_pin;
    if v_count >= app.setting_int('rewards.cluster_limit', 4) then
      v_reason := 'cluster';
    end if;
  end if;
  if v_reason is null then
    select count(*) into v_count from public.referral_attributions
    where referrer_id = v_a.referrer_id and status = 'eligible'
      and eligible_at >= (date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata');
    if v_count >= app.setting_int('rewards.monthly_cap', 50) then
      v_reason := 'monthly_cap';
    end if;
  end if;

  if v_reason is not null then
    update public.referral_attributions
    set status = 'held', status_reason = v_reason, eligible_at = now()
    where referee_id = p_referee;
    insert into public.referral_flags (referrer_id, referee_id, kind, details)
    values (v_a.referrer_id, p_referee, v_reason, jsonb_build_object('count', v_count, 'pincode', v_pin))
    on conflict (referee_id) do nothing;
    perform app.write_audit('referral.held', 'referral_attributions', p_referee::text, null,
      jsonb_build_object('referrer_id', v_a.referrer_id, 'reason', v_reason));
    return;
  end if;

  update public.referral_attributions set status = 'eligible', status_reason = null, eligible_at = now()
  where referee_id = p_referee;
  perform app.credit_referral(v_a.referrer_id, p_referee);
end $$;

create function app.on_profile_completed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.evaluate_referral(new.user_id);
  return null;
end $$;
create trigger candidate_profiles_referral_eligibility
  after update of completed_at on public.candidate_profiles
  for each row when (old.completed_at is null and new.completed_at is not null)
  execute function app.on_profile_completed();

/** "ab***@okaxis": enough for the candidate to recognise their UPI ID. */
create function app.mask_upi(p_upi text) returns text
language sql immutable set search_path = '' as $$
  select left(split_part(p_upi, '@', 1), 2) || '***@' || split_part(p_upi, '@', 2)
$$;

-- ---------------- candidate RPCs ----------------
create function app.require_marketplace_candidate() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;
  if not app.can_browse_jobs() then
    raise exception 'profile_incomplete' using errcode = 'P0001';
  end if;
  return auth.uid();
end $$;

/** The Samarth Rewards dashboard (brief §9): code, counts, balances, progress, history, payouts. */
create function public.my_rewards() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_marketplace_candidate();
  v_code text := app.ensure_referral_code(v_uid);
  v_size int := greatest(app.setting_int('rewards.block_size', 5), 1);
  v_hold int := app.setting_int('rewards.hold_days', 7);
  v_credits int;
  v_blocks int;
  v_next_unlock timestamptz;
begin
  perform app.unlock_reward_blocks(v_uid);
  select count(*) into v_credits from public.reward_ledger where user_id = v_uid and entry_type = 'referral_earned';
  select count(*) into v_blocks from public.reward_ledger where user_id = v_uid and entry_type = 'block_unlocked';
  -- A complete block still in its hold period unlocks on this date.
  if v_credits >= (v_blocks + 1) * v_size then
    select max(c.created_at) + make_interval(days => v_hold) into v_next_unlock
    from (
      select created_at from public.reward_ledger
      where user_id = v_uid and entry_type = 'referral_earned'
      order by created_at, id offset v_blocks * v_size limit v_size
    ) c;
  end if;

  return jsonb_build_object(
    'code', v_code,
    'rules', jsonb_build_object(
      'amount_per_referral', app.setting_int('rewards.amount_per_referral', 20),
      'block_size', v_size,
      'hold_days', v_hold,
      'min_payout', app.setting_int('rewards.min_payout', 100)),
    'counts', (
      select jsonb_build_object(
        'shared', coalesce((select share_count from public.referral_codes where user_id = v_uid), 0),
        'joined', count(*),
        'completed', count(*) filter (where p.completed_at is not null),
        'eligible', count(*) filter (where a.status = 'eligible'),
        'in_review', count(*) filter (where a.status = 'held'))
      from public.referral_attributions a
      left join public.candidate_profiles p on p.user_id = a.referee_id
      where a.referrer_id = v_uid),
    'progress', jsonb_build_object(
      'in_block', v_credits - (v_credits / v_size) * v_size,
      'remaining', v_size - (v_credits - (v_credits / v_size) * v_size),
      'next_unlock_at', v_next_unlock),
    'balances', app.reward_balances(v_uid),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', l.entry_type, 'amount', l.amount, 'at', l.created_at, 'block_no', l.block_no)
        order by l.created_at desc, l.id)
      from (select * from public.reward_ledger where user_id = v_uid order by created_at desc, id limit 50) l
    ), '[]'::jsonb),
    'payouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'amount', r.amount, 'status', r.status, 'upi', app.mask_upi(r.upi_id),
        'requested_at', r.requested_at, 'reviewed_at', r.reviewed_at, 'paid_at', r.paid_at,
        'note', case when r.status = 'rejected' then r.review_note end)
        order by r.requested_at desc)
      from public.payout_requests r where r.user_id = v_uid
    ), '[]'::jsonb),
    'open_payout', exists (
      select 1 from public.payout_requests where user_id = v_uid and status in ('requested', 'approved'))
  );
end $$;

/** Counts a share of the referral code ("Total invited"). Silently capped per day. */
create function public.record_referral_share() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_marketplace_candidate();
begin
  if app.rate_limit('referral_share', v_uid::text, 50, interval '1 day') then
    update public.referral_codes set share_count = share_count + 1 where user_id = v_uid;
  end if;
end $$;

/**
 * Requests a payout of the whole available balance to a UPI ID. One open request at a time.
 * Errors: invalid_upi | payout_pending | nothing_to_withdraw | rate_limited.
 */
create function public.request_payout(p_upi_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_marketplace_candidate();
  v_upi text := lower(btrim(coalesce(p_upi_id, '')));
  v_available int;
  v_id uuid;
begin
  if not app.rate_limit('payout_request', v_uid::text, 5, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if v_upi !~ '^[a-z0-9._-]{2,128}@[a-z][a-z0-9]{1,63}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_upi');
  end if;
  perform app.unlock_reward_blocks(v_uid);
  perform pg_advisory_xact_lock(hashtext('rewards:' || v_uid::text));
  if exists (select 1 from public.payout_requests where user_id = v_uid and status in ('requested', 'approved')) then
    return jsonb_build_object('ok', false, 'error', 'payout_pending');
  end if;
  v_available := (app.reward_balances(v_uid) ->> 'available')::int;
  if v_available < app.setting_int('rewards.min_payout', 100) then
    return jsonb_build_object('ok', false, 'error', 'nothing_to_withdraw');
  end if;
  insert into public.payout_requests (user_id, amount, upi_id) values (v_uid, v_available, v_upi)
  returning id into v_id;
  insert into public.reward_ledger (user_id, entry_type, amount, payout_request_id, created_by)
  values (v_uid, 'payout_requested', v_available, v_id, v_uid);
  -- The UPI ID is never written to the audit log.
  perform app.write_audit('payout.requested', 'payout_requests', v_id::text, null,
    jsonb_build_object('amount', v_available));
  return jsonb_build_object('ok', true, 'id', v_id, 'amount', v_available);
end $$;

-- ---------------- admin RPCs (rewards.manage, MFA) ----------------
create function app.require_rewards_admin() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_permission('rewards.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return auth.uid();
end $$;

/** The payout queue with what finance needs to pay and judge the request. */
create function public.admin_payout_requests(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_rewards_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'user_id', r.user_id, 'full_name', p.full_name, 'amount', r.amount, 'upi_id', r.upi_id,
      'status', r.status, 'requested_at', r.requested_at, 'reviewed_at', r.reviewed_at,
      'review_note', r.review_note, 'paid_reference', r.paid_reference, 'paid_at', r.paid_at,
      'eligible_referrals', (select count(*) from public.referral_attributions a
                             where a.referrer_id = r.user_id and a.status = 'eligible'),
      'open_flags', (select count(*) from public.referral_flags f
                     where f.referrer_id = r.user_id and f.status = 'open'))
      order by r.requested_at)
    from public.payout_requests r
    join public.candidate_profiles p on p.user_id = r.user_id
    where p_status is null or r.status::text = p_status
  ), '[]'::jsonb);
end $$;

/** Approve or reject a requested (or approved, not yet paid) payout. Rejecting releases the amount. */
create function public.admin_review_payout(p_id uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := app.require_rewards_admin();
  v_r public.payout_requests;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_r from public.payout_requests where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if p_approve and v_r.status <> 'requested' or not p_approve and v_r.status not in ('requested', 'approved') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if not p_approve and v_note is null then
    return jsonb_build_object('ok', false, 'error', 'note_required');
  end if;
  update public.payout_requests
  set status = case when p_approve then 'approved'::public.payout_status else 'rejected' end,
      reviewed_by = v_admin, reviewed_at = now(), review_note = v_note
  where id = p_id;
  if not p_approve then
    insert into public.reward_ledger (user_id, entry_type, amount, payout_request_id, note, created_by)
    values (v_r.user_id, 'payout_rejected', v_r.amount, p_id, v_note, v_admin);
  end if;
  perform app.write_audit(case when p_approve then 'payout.approved' else 'payout.rejected' end,
    'payout_requests', p_id::text, jsonb_build_object('status', v_r.status),
    jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end, 'note', v_note));
  return jsonb_build_object('ok', true);
end $$;

/** Records a payment made outside the app. Only now is the amount shown to the candidate as paid. */
create function public.admin_mark_payout_paid(p_id uuid, p_reference text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := app.require_rewards_admin();
  v_r public.payout_requests;
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  select * into v_r from public.payout_requests where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_r.status <> 'approved' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if v_ref is null or length(v_ref) > 100 then
    return jsonb_build_object('ok', false, 'error', 'reference_required');
  end if;
  update public.payout_requests
  set status = 'paid', paid_reference = v_ref, paid_by = v_admin, paid_at = now()
  where id = p_id;
  insert into public.reward_ledger (user_id, entry_type, amount, payout_request_id, note, created_by)
  values (v_r.user_id, 'payout_paid', v_r.amount, p_id, v_ref, v_admin);
  perform app.write_audit('payout.paid', 'payout_requests', p_id::text, jsonb_build_object('status', 'approved'),
    jsonb_build_object('status', 'paid', 'reference', v_ref));
  return jsonb_build_object('ok', true);
end $$;

/** Referrals held by the fraud checks, for review. */
create function public.admin_referral_flags(p_status text default 'open') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_rewards_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', f.id, 'kind', f.kind, 'details', f.details, 'status', f.status, 'created_at', f.created_at,
      'review_note', f.review_note, 'referrer_id', f.referrer_id, 'referrer_name', rp.full_name,
      'referee_id', f.referee_id, 'referee_name', ep.full_name, 'referee_pincode', ep.pincode,
      'referrer_eligible', (select count(*) from public.referral_attributions a
                            where a.referrer_id = f.referrer_id and a.status = 'eligible'))
      order by f.created_at)
    from public.referral_flags f
    join public.candidate_profiles rp on rp.user_id = f.referrer_id
    left join public.candidate_profiles ep on ep.user_id = f.referee_id
    where p_status is null or f.status::text = p_status
  ), '[]'::jsonb);
end $$;

/** Clear a flag (the referral becomes eligible and is credited) or confirm it (rejected). */
create function public.admin_review_referral_flag(p_id uuid, p_clear boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := app.require_rewards_admin();
  v_f public.referral_flags;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into v_f from public.referral_flags where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_f.status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if v_note is null then
    return jsonb_build_object('ok', false, 'error', 'note_required');
  end if;
  update public.referral_flags
  set status = case when p_clear then 'cleared'::public.referral_flag_status else 'confirmed' end,
      reviewed_by = v_admin, reviewed_at = now(), review_note = v_note
  where id = p_id;
  if p_clear then
    update public.referral_attributions set status = 'eligible', status_reason = 'cleared_by_admin'
    where referee_id = v_f.referee_id and status = 'held';
    perform app.credit_referral(v_f.referrer_id, v_f.referee_id, 'cleared: ' || v_note);
  else
    update public.referral_attributions set status = 'rejected', status_reason = 'fraud_confirmed'
    where referee_id = v_f.referee_id and status = 'held';
  end if;
  perform app.write_audit(case when p_clear then 'referral.cleared' else 'referral.rejected' end,
    'referral_flags', p_id::text, jsonb_build_object('status', 'open'),
    jsonb_build_object('status', case when p_clear then 'cleared' else 'confirmed' end, 'note', v_note));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- schedule and backfill ----------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('samarth-unlock-rewards', '17 * * * *', 'select app.unlock_all_reward_blocks()');
  end if;
end $$;

-- Referees who completed their profile before this migration are evaluated now.
select app.evaluate_referral(referee_id) from public.referral_attributions where status = 'pending';

-- ---------------- privileges ----------------
revoke execute on function app.setting_int(text, int), app.reward_balances(uuid), app.unlock_reward_blocks(uuid),
  app.unlock_all_reward_blocks(), app.credit_referral(uuid, uuid, text), app.evaluate_referral(uuid),
  app.on_profile_completed(), app.mask_upi(text), app.require_marketplace_candidate(),
  app.require_rewards_admin(), app.enforce_payout_transition()
  from public, anon, authenticated;
revoke execute on function public.my_rewards(), public.record_referral_share(), public.request_payout(text),
  public.admin_payout_requests(text), public.admin_review_payout(uuid, boolean, text),
  public.admin_mark_payout_paid(uuid, text), public.admin_referral_flags(text),
  public.admin_review_referral_flag(uuid, boolean, text)
  from public, anon;
grant execute on function public.my_rewards(), public.record_referral_share(), public.request_payout(text),
  public.admin_payout_requests(text), public.admin_review_payout(uuid, boolean, text),
  public.admin_mark_payout_paid(uuid, text), public.admin_referral_flags(text),
  public.admin_review_referral_flag(uuid, boolean, text)
  to authenticated;
grant execute on all functions in schema app to service_role;
