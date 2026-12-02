-- Final privilege sweep for internal functions (runs after every function exists).
-- Client roles may execute only the read-only helpers that RLS policies and client-invoked triggers
-- call. Everything else in `app` (audit writers, rate limiter, schedulers, trigger bodies) is
-- reachable only through trusted server code. Locked in by packages/db-tests (function allowlist).

revoke execute on all functions in schema app from public, anon, authenticated;

grant execute on function
  app.ctx(text),
  app.my_role(),
  app.is_active_user(),
  app.is_candidate(),
  app.is_employer(),
  app.has_permission(text),
  app.my_company_ids(boolean),
  app.is_launch_locality(uuid),
  app.is_taxonomy_code(public.taxonomy_kind, text),
  app.are_taxonomy_codes(public.taxonomy_kind, text[])
to anon, authenticated;

grant execute on all functions in schema app to service_role;
