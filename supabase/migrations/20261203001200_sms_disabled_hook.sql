-- Development "Send SMS" hook that REFUSES every send (no paid SMS provider in development).
--
-- Supabase will not enable phone sign-in without an SMS sender. Pointing the Send SMS hook here
-- satisfies that while sending nothing: test numbers (auth.sms.test_otp) are answered by Supabase
-- Auth itself and never reach the hook, and every other number gets this error instead of an SMS.
-- Production must NOT use this hook; it enables a real provider (enforced by `pnpm auth:check`).
create function public.sms_disabled_hook(event jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('error', jsonb_build_object(
    'http_code', 503,
    'message', 'SMS sending is disabled in this environment. Use a configured test number.'
  ))
$$;
revoke execute on function public.sms_disabled_hook(jsonb) from public, anon, authenticated;
grant execute on function public.sms_disabled_hook(jsonb) to supabase_auth_admin;
