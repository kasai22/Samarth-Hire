-- Employee S8: notifications (brief §12, PRD §11.1, D-56, D-75).
-- Every event the brief lists writes one row to public.notifications (the in-app inbox, stored in
-- Supabase) and, when the candidate allows that kind of push, one row to notification_outbox. The
-- portal dispatcher claims outbox rows with the service role, renders the text from the shared i18n
-- catalogue in the candidate's language and sends it through Expo Push. Push data carries the
-- notification id and an in-app link only; text names a job title or an amount, never a person,
-- phone number, UPI ID or profile detail.

-- ---------------- schema ----------------
alter table public.notification_preferences
  add column push_job_alerts boolean not null default true,
  add column push_rewards boolean not null default true;
grant update (push_job_alerts, push_rewards) on public.notification_preferences to authenticated;

-- One notification per source event, however often a trigger or job runs.
alter table public.notifications add column dedupe_key text unique;

insert into public.app_settings (key, value, description, is_public) values
  ('notifications.job_alert_max_age_hours', '24', 'Jobs published within this many hours count for the daily job alert', false),
  ('notifications.max_devices', '5', 'Active push devices kept per user; older ones are disabled', false),
  ('notifications.push_max_attempts', '5', 'Delivery attempts before a push outbox row is marked failed', false)
on conflict (key) do nothing;

-- ---------------- helpers ----------------
/** The push preference that governs a notification type. */
create function app.notification_category(p_type text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_type like 'application\_%' then 'application'
    when p_type = 'job_alert' then 'job_alert'
    when p_type like 'referral\_%' or p_type like 'reward\_%' or p_type like 'payout\_%' then 'rewards'
    else 'account'
  end
$$;

/**
 * Stores a notification and queues its push. Idempotent on p_dedupe. The push is queued only when
 * the matching preference is on; the in-app row is always kept.
 */
create function app.notify(p_user uuid, p_type text, p_params jsonb, p_link text, p_dedupe text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_push boolean;
begin
  insert into public.notifications (user_id, type, title_key, body_key, params, link, dedupe_key)
  values (p_user, p_type, 'notifications.' || p_type || '.title', 'notifications.' || p_type || '.body',
          coalesce(p_params, '{}'::jsonb), p_link, p_dedupe)
  on conflict (dedupe_key) do nothing
  returning id into v_id;
  if v_id is null then
    return null;
  end if;

  select case app.notification_category(p_type)
           when 'application' then np.push_application_updates
           when 'job_alert' then np.push_job_alerts
           when 'rewards' then np.push_rewards
           else np.push_account
         end
  into v_push
  from public.notification_preferences np where np.user_id = p_user;

  if coalesce(v_push, true) then
    insert into public.notification_outbox (channel, recipient_user_id, template, params, dedupe_key)
    values ('push', p_user, p_type,
            coalesce(p_params, '{}'::jsonb) || jsonb_build_object('notification_id', v_id, 'link', p_link),
            'push:' || p_dedupe)
    on conflict (dedupe_key) do nothing;
  end if;
  return v_id;
end $$;

/** Server-side analytics (brief §15): salted user hash, no personal data. */
create function app.track_server(p_event text, p_user uuid, p_props jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.analytics_events (event, user_ref, props, app)
  select p_event,
         encode(extensions.digest(coalesce((select value #>> '{}' from public.app_settings
                                            where key = 'analytics.user_salt'), '') || p_user::text, 'sha256'), 'hex'),
         coalesce(p_props, '{}'::jsonb), 'server'
$$;

-- ---------------- application events ----------------
/** Submitted, shortlisted, contacted, interview scheduled, selected, not selected (D-75). */
create function app.notify_application_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_app record;
  v_type text;
begin
  select a.id, a.candidate_id, j.title into v_app
  from public.applications a join public.jobs j on j.id = a.job_id
  where a.id = new.application_id;

  v_type := case
    when new.from_status is null then 'application_submitted'
    when new.is_correction then 'application_updated'
    when new.to_status in ('shortlisted', 'contacted', 'interview_scheduled', 'selected', 'rejected')
      then 'application_' || new.to_status::text
    else 'application_updated'
  end;

  perform app.notify(v_app.candidate_id, v_type,
    jsonb_build_object('application_id', v_app.id, 'job', v_app.title),
    '/application/' || v_app.id, 'application_status:' || new.id);
  if new.from_status is not null then
    perform app.track_server('application_status_changed', v_app.candidate_id,
      jsonb_build_object('status', new.to_status, 'correction', new.is_correction));
  end if;
  return null;
end $$;
create trigger application_status_history_notify after insert on public.application_status_history
  for each row execute function app.notify_application_status();

-- ---------------- referral and reward events ----------------
/** A friend registered with the candidate's code. The friend is not named. */
create function app.notify_referral_registered() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.notify(new.referrer_id, 'referral_registered', '{}'::jsonb, '/rewards',
    'referral_registered:' || new.referee_id);
  perform app.track_server('referral_registered', new.referrer_id);
  return null;
end $$;
create trigger referral_attributions_notify after insert on public.referral_attributions
  for each row execute function app.notify_referral_registered();

/** Ledger credits: a referral became eligible, a ₹100 block unlocked, a payout was requested. */
create function app.notify_reward_entry() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.entry_type = 'referral_earned' then
    perform app.notify(new.user_id, 'referral_eligible', jsonb_build_object('amount', new.amount), '/rewards',
      'reward_entry:' || new.id);
    perform app.track_server('referral_qualified', new.user_id);
  elsif new.entry_type = 'block_unlocked' then
    perform app.notify(new.user_id, 'reward_unlocked', jsonb_build_object('amount', new.amount), '/rewards',
      'reward_entry:' || new.id);
    perform app.track_server('referral_reward_unlocked', new.user_id, jsonb_build_object('block_no', new.block_no));
  elsif new.entry_type = 'payout_requested' then
    perform app.track_server('payout_requested', new.user_id);
  end if;
  return null;
end $$;
create trigger reward_ledger_notify after insert on public.reward_ledger
  for each row execute function app.notify_reward_entry();

/** Payout approved, rejected or paid. "Paid" is sent only when finance records the payment. */
create function app.notify_payout_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected', 'paid') then
    perform app.notify(new.user_id, 'payout_' || new.status::text, jsonb_build_object('amount', new.amount),
      '/rewards', 'payout:' || new.id || ':' || new.status::text);
  end if;
  return null;
end $$;
create trigger payout_requests_notify after update of status on public.payout_requests
  for each row execute function app.notify_payout_status();

-- ---------------- relevant new jobs ----------------
/**
 * Daily job alert: one notification per candidate per IST day, counting open jobs in their preferred
 * categories published since their last alert (at most the configured window), not yet applied to.
 */
create function app.send_job_alerts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_window interval := make_interval(hours => app.setting_int('notifications.job_alert_max_age_hours', 24));
  v_today text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
  v_sent integer := 0;
  r record;
begin
  for r in
    select cp.user_id,
           (select count(*) from public.jobs j
            where j.category_id in (select pc.category_id from public.candidate_preferred_categories pc
                                    where pc.candidate_id = cp.user_id)
              and j.published_at > greatest(now() - v_window,
                    coalesce((select max(n.created_at) from public.notifications n
                              where n.user_id = cp.user_id and n.type = 'job_alert'), '-infinity'))
              and app.job_accepts_applications(j.id)
              and not exists (select 1 from public.applications a
                              where a.job_id = j.id and a.candidate_id = cp.user_id)) as jobs
    from public.candidate_profiles cp
    join public.profiles p on p.user_id = cp.user_id
    join public.notification_preferences np on np.user_id = cp.user_id
    where cp.completed_at is not null and p.account_status = 'active' and np.push_job_alerts
  loop
    if r.jobs > 0 and app.notify(r.user_id, 'job_alert', jsonb_build_object('count', r.jobs), '/jobs',
                                 'job_alert:' || r.user_id || ':' || v_today) is not null then
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end $$;

-- ---------------- devices ----------------
/** Registers this phone's Expo push token for the signed-in user (a shared phone moves to them). */
create function public.register_push_token(p_token text, p_app_version text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_max integer := app.setting_int('notifications.max_devices', 5);
begin
  if v_user is null or not app.is_active_user() then
    return jsonb_build_object('ok', false, 'error', 'not_signed_in');
  end if;
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,200}\]$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_request');
  end if;
  if not app.rate_limit('push_token', v_user::text, 20, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  insert into public.device_tokens (user_id, expo_push_token, app_version)
  values (v_user, p_token, left(p_app_version, 32))
  on conflict (expo_push_token) do update
    set user_id = excluded.user_id, app_version = excluded.app_version, last_seen_at = now(), disabled_at = null;
  update public.device_tokens set disabled_at = now()
  where user_id = v_user and disabled_at is null
    and id not in (select id from public.device_tokens where user_id = v_user and disabled_at is null
                   order by last_seen_at desc limit v_max);
  return jsonb_build_object('ok', true);
end $$;

/** Stops pushes to this phone (sign-out, or notifications turned off in the app). */
create function public.unregister_push_token(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.device_tokens set disabled_at = now()
  where expo_push_token = p_token and user_id = auth.uid() and disabled_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- dispatcher (service role only) ----------------
/**
 * Claims due push rows (skip locked, so parallel runs never send twice) and leases them for five
 * minutes. Returns what the dispatcher needs: template, params, language and active tokens.
 */
create function public.claim_push_outbox(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rows jsonb;
begin
  with due as (
    select o.id from public.notification_outbox o
    where o.channel = 'push' and o.status = 'queued' and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
    for update skip locked
  ), claimed as (
    update public.notification_outbox o
    set attempts = o.attempts + 1, next_attempt_at = now() + interval '5 minutes'
    from due where o.id = due.id
    returning o.id, o.recipient_user_id, o.template, o.params, o.attempts
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'template', c.template, 'params', c.params, 'attempts', c.attempts,
    'language', coalesce(p.preferred_language::text, 'en'),
    'tokens', coalesce((select jsonb_agg(d.expo_push_token order by d.last_seen_at desc)
                        from public.device_tokens d
                        where d.user_id = c.recipient_user_id and d.disabled_at is null), '[]'::jsonb))), '[]'::jsonb)
  into v_rows
  from claimed c left join public.profiles p on p.user_id = c.recipient_user_id;
  return v_rows;
end $$;

/**
 * Records delivery results: [{id, status: sent|skipped|failed, error?, retry?, invalid_tokens?}].
 * A retryable failure goes back to the queue with backoff until the attempt limit.
 */
create function public.complete_push_outbox(p_results jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_max integer := app.setting_int('notifications.push_max_attempts', 5);
  r jsonb;
begin
  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    update public.notification_outbox o
    set status = case
          when r ->> 'status' = 'sent' then 'sent'::public.outbox_status
          when r ->> 'status' = 'skipped' then 'skipped'
          when coalesce((r ->> 'retry')::boolean, false) and o.attempts < v_max then 'queued'
          else 'failed' end,
        sent_at = case when r ->> 'status' = 'sent' then now() else o.sent_at end,
        last_error = left(r ->> 'error', 300),
        next_attempt_at = case when r ->> 'status' = 'failed' then now() + make_interval(mins => power(2, o.attempts)::int)
                               else o.next_attempt_at end
    where o.id = (r ->> 'id')::uuid and o.channel = 'push';

    update public.device_tokens set disabled_at = now()
    where disabled_at is null
      and expo_push_token in (select jsonb_array_elements_text(coalesce(r -> 'invalid_tokens', '[]'::jsonb)));
  end loop;
end $$;

-- ---------------- schedule ----------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    -- 04:00 UTC = 09:30 IST.
    perform cron.schedule('samarth-job-alerts', '0 4 * * *', 'select app.send_job_alerts()');
  end if;
end $$;

-- ---------------- privileges ----------------
revoke execute on function app.notification_category(text), app.notify(uuid, text, jsonb, text, text),
  app.track_server(text, uuid, jsonb), app.notify_application_status(), app.notify_referral_registered(),
  app.notify_reward_entry(), app.notify_payout_status(), app.send_job_alerts()
  from public, anon, authenticated;
revoke execute on function public.register_push_token(text, text), public.unregister_push_token(text)
  from public, anon;
grant execute on function public.register_push_token(text, text), public.unregister_push_token(text)
  to authenticated;
revoke execute on function public.claim_push_outbox(integer), public.complete_push_outbox(jsonb)
  from public, anon, authenticated;
grant execute on function public.claim_push_outbox(integer), public.complete_push_outbox(jsonb) to service_role;
grant execute on all functions in schema app to service_role;
