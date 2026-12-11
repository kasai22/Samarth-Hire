-- Candidate sign-in through the MSG91 OTP widget (D-119).
--
-- MSG91 sends and checks the code; Supabase still owns the account and the session. After the app
-- has verified the code with MSG91, the portal checks MSG91's access token on the server and ARMS a
-- bridge row for that number. The app then asks Supabase Auth for a phone OTP as usual: the Send
-- SMS hook (the portal route in production, sms_disabled_hook locally) CAPTURES that OTP into the
-- armed row instead of sending an SMS, and the app CLAIMS it once with the same access token and
-- signs in with it. Supabase therefore issues a normal session, with its own rate limits per device.
--
-- * A row lives 2 minutes, holds the OTP only between capture and claim, and is claimed once.
-- * The access token is stored only as a SHA-256 hash; a hash can arm only once (replay guard).
-- * Rows older than a day are deleted when the next bridge is armed.
-- * Service role only (and the Supabase Auth admin for the database hook); no client access.

create table app.otp_bridge (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  phone text not null check (phone ~ '^91[6-9][0-9]{9}$'),
  otp text check (otp is null or otp ~ '^[0-9]{4,10}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz
);
create index otp_bridge_phone_idx on app.otp_bridge (phone, created_at desc);
alter table app.otp_bridge enable row level security;
revoke all on app.otp_bridge from public, anon, authenticated, service_role;

/** Arms a bridge for a number MSG91 has verified. 'armed', or 'token_used' if the token was seen. */
create function public.otp_bridge_arm(p_phone text, p_token_hash text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_phone, '') !~ '^91[6-9][0-9]{9}$' or coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid_request';
  end if;
  delete from app.otp_bridge where created_at < now() - interval '1 day';
  insert into app.otp_bridge (token_hash, phone, expires_at)
  values (p_token_hash, p_phone, now() + interval '2 minutes')
  on conflict (token_hash) do nothing;
  return case when found then 'armed' else 'token_used' end;
end;
$$;

/**
 * Called by the Send SMS hook with the OTP Supabase Auth generated. True when the number has an
 * armed, unclaimed bridge: the OTP is kept for the claim and no SMS must be sent. The newest OTP
 * wins, because Supabase Auth replaces a number's previous OTP when it issues a new one.
 */
create function public.otp_bridge_capture(p_phone text, p_otp text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_hash text;
begin
  if coalesce(p_otp, '') !~ '^[0-9]{4,10}$' then
    return false;
  end if;
  select token_hash into v_hash from app.otp_bridge
  where phone = v_phone and claimed_at is null and expires_at > now()
  order by created_at desc limit 1
  for update;
  if v_hash is null then
    return false;
  end if;
  update app.otp_bridge set otp = p_otp where token_hash = v_hash;
  return true;
end;
$$;

/** Hands the captured OTP to the holder of the access token, once. Null if not (yet) captured. */
create function public.otp_bridge_claim(p_phone text, p_token_hash text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_otp text;
begin
  with c as (
    select token_hash, otp from app.otp_bridge
    where token_hash = p_token_hash and phone = p_phone and claimed_at is null
      and expires_at > now() and otp is not null
    for update
  )
  update app.otp_bridge b set claimed_at = now(), otp = null
  from c where b.token_hash = c.token_hash
  returning c.otp into v_otp;
  return v_otp;
end;
$$;

revoke execute on function public.otp_bridge_arm(text, text) from public, anon, authenticated;
revoke execute on function public.otp_bridge_capture(text, text) from public, anon, authenticated;
revoke execute on function public.otp_bridge_claim(text, text) from public, anon, authenticated;
grant execute on function public.otp_bridge_arm(text, text) to service_role;
grant execute on function public.otp_bridge_capture(text, text) to service_role, supabase_auth_admin;
grant execute on function public.otp_bridge_claim(text, text) to service_role;

-- The development hook still refuses every real send, but it now completes a bridged sign-in, so
-- the MSG91 widget can be tested against a local or development project.
create or replace function public.sms_disabled_hook(event jsonb) returns jsonb
language plpgsql volatile set search_path = '' as $$
begin
  if public.otp_bridge_capture(event #>> '{user,phone}', event #>> '{sms,otp}') then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 503,
    'message', 'SMS sending is disabled in this environment. Use a configured test number.'
  ));
end;
$$;
