-- Employee S2 — profile management (EMP-020, EMPLOYEE_APP_GAP_ANALYSIS.md S2).
--
-- Profile sections reuse the S1 column grants and validation trigger, so editing needs no new
-- write paths. This migration adds the one new action: a candidate can ask for their account to be
-- deleted. The request goes to the existing admin queue (public.data_requests, D-45); nothing is
-- deleted or deactivated automatically, so the account keeps working until an admin handles it.

create function public.request_account_deletion(p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_req public.data_requests;
begin
  if v_uid is null or not app.is_candidate() then
    raise exception 'not_a_candidate' using errcode = 'insufficient_privilege';
  end if;

  -- One open request at a time: asking again returns the existing one.
  select * into v_req from public.data_requests
  where user_id = v_uid and type = 'deletion' and status in ('open', 'in_progress')
  order by created_at desc limit 1;
  if found then
    return jsonb_build_object('ok', true, 'id', v_req.id, 'created_at', v_req.created_at, 'existing', true);
  end if;

  -- User errors are returned (not raised) so the rate-limit counter is kept.
  if not app.rate_limit('data_request', v_uid::text, 3, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  insert into public.data_requests (user_id, type, notes)
  values (v_uid, 'deletion', nullif(left(btrim(coalesce(p_reason, '')), 1000), ''))
  returning * into v_req;
  -- The free-text reason stays in data_requests (admin-only); the audit row records the event only.
  perform app.write_audit('data_request.created', 'data_requests', v_req.id::text, null,
    jsonb_build_object('type', 'deletion'));

  return jsonb_build_object('ok', true, 'id', v_req.id, 'created_at', v_req.created_at, 'existing', false);
end $$;

revoke execute on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;
