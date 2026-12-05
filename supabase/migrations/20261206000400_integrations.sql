-- Release Phase 4: integration plumbing with every live operation still off.
-- * Refund webhooks (refund.created / processed / failed) are stored idempotently in payment_events
--   and drive the same payment_refund_result the gateway answer uses (D-114).
-- * The portal job runner can list refunds still waiting on the gateway (reconciliation).
-- * Scheduled-job health: what pg_cron runs and whether the last runs succeeded.
-- * A delivery log for outbound email and SMS (no addresses, numbers or message text are stored).

-- ---------------- refund webhooks ----------------

/**
 * One refund webhook delivery (service role). The refund is found by our id (sent to the gateway as
 * notes.samarth_refund_id) or by the gateway refund id; amount and gateway id must agree with ours.
 * Redelivery of the same event id is a no-op.
 */
create function public.payment_process_refund_event(
  p_provider text, p_event_id text, p_event_type text, p_payload jsonb, p_refund jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_event uuid;
  v_r public.refunds;
  v_id uuid;
  v_gateway_id text := nullif(btrim(coalesce(p_refund ->> 'id', '')), '');
  v_ours text := p_refund ->> 'samarth_refund_id';
  v_amount bigint := case when coalesce(p_refund ->> 'amount', '') ~ '^[0-9]{1,12}$' then (p_refund ->> 'amount')::bigint end;
  v_status text;
  v_res jsonb;
  v_error text;
begin
  insert into public.payment_events (provider, provider_event_id, event_type, payload_redacted, signature_valid)
  values (p_provider, p_event_id, p_event_type, coalesce(p_payload, '{}'::jsonb), true)
  on conflict (provider, provider_event_id) do nothing
  returning id into v_event;
  if v_event is null then
    return jsonb_build_object('ok', true, 'result', 'duplicate_event');
  end if;

  v_status := case p_event_type when 'refund.created' then 'pending' when 'refund.processed' then 'processed'
                                when 'refund.failed' then 'failed' end;
  if v_ours ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_id := v_ours::uuid;
  elsif v_gateway_id is not null then
    v_id := public.payment_refund_by_provider_id(v_gateway_id);
  end if;
  select * into v_r from public.refunds where id = v_id;
  if v_r.id is not null then
    -- The admin order page lists an order's refund events by refund.order_id.
    update public.payment_events
    set payload_redacted = jsonb_set(payload_redacted, '{refund}',
      coalesce(payload_redacted -> 'refund', '{}'::jsonb) || jsonb_build_object('order_id', v_r.order_id))
    where id = v_event;
  end if;

  if v_status is null then
    v_error := 'unhandled_event';
  elsif v_r.id is null then
    v_error := 'unknown_refund';
  elsif v_r.provider is distinct from p_provider then
    v_error := 'provider_mismatch';
  elsif v_r.provider_refund_id is not null and v_gateway_id is not null and v_r.provider_refund_id <> v_gateway_id then
    v_error := 'refund_id_mismatch';
  elsif v_amount is distinct from v_r.amount_paise then
    v_error := 'amount_mismatch';
  end if;

  if v_error is not null then
    update public.payment_events set processing_status = 'ignored', processed_at = now(), error = v_error where id = v_event;
    if v_error in ('refund_id_mismatch', 'amount_mismatch') then
      perform set_config('samarth.actor_kind', 'system', true);
      perform app.write_audit('refund.webhook_mismatch', 'refunds', v_r.id::text, null,
        jsonb_build_object('error', v_error, 'provider_refund_id', v_gateway_id, 'amount', v_amount));
      perform set_config('samarth.actor_kind', '', true);
      perform app.notify_admins('payments.refund', 'admin_refund_failed',
        jsonb_build_object('order_number', (select order_number from public.orders where id = v_r.order_id)),
        '/orders/' || v_r.order_id, 'refund_mismatch:' || v_r.id || ':' || p_event_id);
    end if;
    return jsonb_build_object('ok', true, 'result', v_error);
  end if;

  v_res := public.payment_refund_result(v_r.id, v_status, v_gateway_id,
    case when v_status = 'failed' then coalesce(p_refund ->> 'error', 'gateway_failed') end);
  update public.payment_events
  set processing_status = case when (v_res ->> 'ok')::boolean then 'processed' else 'ignored' end::public.event_processing_status,
      processed_at = now(),
      error = case when (v_res ->> 'ok')::boolean then null else v_res ->> 'error' end
  where id = v_event;
  return jsonb_build_object('ok', true, 'result', coalesce(v_res ->> 'result', v_res ->> 'error'), 'refund_id', v_r.id);
end $$;

/**
 * Refunds the gateway accepted but has not finished (status processing, gateway id known) for longer
 * than p_min_age_minutes: the job runner asks the gateway for their state (service role).
 */
create function public.payment_pending_refunds(p_min_age_minutes int default 15, p_limit int default 20) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('refund_id', r.id, 'provider', r.provider,
    'provider_refund_id', r.provider_refund_id, 'provider_payment_id', t.provider_payment_id, 'amount_paise', r.amount_paise)
    order by r.updated_at), '[]'::jsonb)
  from (
    select * from public.refunds
    where status = 'processing' and provider_refund_id is not null
      and updated_at <= now() - make_interval(mins => greatest(coalesce(p_min_age_minutes, 15), 1))
    order by updated_at
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
  ) r
  join public.payment_transactions t on t.id = r.transaction_id
$$;

-- ---------------- scheduled job health ----------------

/**
 * Which database jobs pg_cron runs and how their last run went (service role; the job runner and
 * the health check report it). Returns pg_cron = false where the extension is absent.
 */
create function public.scheduled_jobs_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if to_regclass('cron.job') is null then
    return jsonb_build_object('pg_cron', false, 'jobs', '[]'::jsonb);
  end if;
  execute $q$
    select coalesce(jsonb_agg(jsonb_build_object(
      'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
      'last_status', d.status, 'last_start', d.start_time, 'last_end', d.end_time) order by j.jobname), '[]'::jsonb)
    from cron.job j
    left join lateral (
      select status, start_time, end_time from cron.job_run_details r
      where r.jobid = j.jobid order by r.start_time desc limit 1
    ) d on true
    where j.jobname like 'samarth-%'
  $q$ into v;
  return jsonb_build_object('pg_cron', true, 'jobs', v);
end $$;

-- ---------------- outbound message delivery log ----------------

/**
 * One row per email or SMS the server tried to send. Identifies the recipient only by a salted
 * hash (to spot repeats and answer "did we send it?"), never by address or number, and never stores
 * message text or codes. Service role only (RLS on, no policies).
 */
create table public.message_deliveries (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('email', 'sms')),
  template text not null check (template ~ '^[a-z0-9_.]{1,60}$'),
  provider text not null check (provider ~ '^[a-z0-9_]{1,30}$'),
  provider_message_id text check (provider_message_id is null or length(provider_message_id) <= 200),
  recipient_hash text not null check (recipient_hash ~ '^[0-9a-f]{64}$'),
  status text not null check (status in ('sent', 'failed', 'not_configured', 'delivered', 'bounced', 'complained')),
  error text check (error is null or length(error) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index message_deliveries_recent_idx on public.message_deliveries (created_at desc);
create index message_deliveries_provider_idx on public.message_deliveries (provider, provider_message_id)
  where provider_message_id is not null;
alter table public.message_deliveries enable row level security;
create trigger message_deliveries_touch before update on public.message_deliveries
  for each row execute function app.touch_updated_at();
revoke all on public.message_deliveries from public, anon, authenticated;
grant select, insert, update on public.message_deliveries to service_role;

create function public.record_message_delivery(
  p_channel text, p_template text, p_provider text, p_recipient_hash text, p_status text,
  p_provider_message_id text default null, p_error text default null
) returns uuid
language sql security definer set search_path = '' as $$
  insert into public.message_deliveries (channel, template, provider, recipient_hash, status, provider_message_id, error)
  values (p_channel, p_template, p_provider, p_recipient_hash, p_status, p_provider_message_id, left(p_error, 300))
  returning id
$$;

-- ---------------- privileges ----------------
revoke execute on function public.payment_process_refund_event(text, text, text, jsonb, jsonb),
  public.payment_pending_refunds(int, int), public.scheduled_jobs_status(),
  public.record_message_delivery(text, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.payment_process_refund_event(text, text, text, jsonb, jsonb),
  public.payment_pending_refunds(int, int), public.scheduled_jobs_status(),
  public.record_message_delivery(text, text, text, text, text, text, text)
  to service_role;
