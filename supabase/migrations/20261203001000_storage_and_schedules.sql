-- Private file storage (PRD §20 file privacy) and scheduled jobs.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('candidate-files', 'candidate-files', false, 5242880, array[
    'application/pdf', 'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]),
  ('company-logos', 'company-logos', true, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- candidate-files: a candidate can only touch objects under their own folder "{uid}/…".
-- Employers have NO storage policy: CV access is a 60-second signed URL issued by the server
-- after checking the application belongs to their company (slice S8).
create policy candidate_files_owner_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'candidate-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select app.is_candidate())
    and lower(storage.extension(name)) in ('pdf', 'doc', 'docx')
  );
create policy candidate_files_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'candidate-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy candidate_files_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'candidate-files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- company-logos: public read (bucket is public); writes only into the owner's company folder.
create policy company_logos_member_write on storage.objects for insert to authenticated
  with check (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (select c::text from app.my_company_ids(true) c)
    and (select app.is_employer())
  );
create policy company_logos_member_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'company-logos'
    and (storage.foldername(name))[1] in (select c::text from app.my_company_ids(true) c)
  );

-- ---------------- scheduled jobs ----------------
-- Expire listings whose validity or deadline has passed (PRD §10.1). Idempotent.
create function app.expire_due_jobs() returns int
language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  perform set_config('samarth.actor_kind', 'system', true);
  perform set_config('samarth.reason_code', 'validity_ended', true);
  update public.jobs set status = 'expired'
  where status in ('active', 'paused', 'suspended') and expires_at <= now();
  get diagnostics v_count = row_count;
  perform set_config('samarth.reason_code', '', true);
  return v_count;
end $$;
revoke execute on function app.expire_due_jobs() from public, anon, authenticated;
grant execute on function app.expire_due_jobs() to service_role;

-- pg_cron is available on hosted Supabase; skipped where absent (e.g. the PGlite test harness).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('samarth-expire-jobs', '*/5 * * * *', 'select app.expire_due_jobs()');
  else
    raise notice 'pg_cron not available: job expiry must be scheduled externally';
  end if;
end $$;
