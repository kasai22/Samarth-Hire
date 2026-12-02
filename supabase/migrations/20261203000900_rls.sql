-- Row Level Security and explicit grants (ARCHITECTURE §5.4).
-- Principles: RLS on every table, default deny, explicit column-level grants for client roles.
-- Status changes, payments, applications and moderation happen only through trusted functions
-- (added per slice) — clients have no UPDATE grant on status columns.

-- 1. Enable RLS everywhere in public. (Not FORCE: trusted SECURITY DEFINER functions run as the
--    table owner and must bypass RLS; client roles never own tables.)
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

-- 2. Start from zero for client roles.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all tables in schema app from anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- ---------------- reference data: readable by everyone (active rows) ----------------
grant select on public.cities, public.localities, public.sectors, public.job_categories, public.taxonomy_options
  to anon, authenticated;
create policy cities_read on public.cities for select to anon, authenticated using (is_active);
create policy localities_read on public.localities for select to anon, authenticated using (is_active);
create policy sectors_read on public.sectors for select to anon, authenticated using (is_active);
create policy job_categories_read on public.job_categories for select to anon, authenticated using (is_active);
create policy taxonomy_options_read on public.taxonomy_options for select to anon, authenticated using (is_active);
-- Admins with taxonomy.manage also see inactive rows (writes via admin RPCs, slice S9).
create policy cities_admin_read on public.cities for select to authenticated using ((select app.has_permission('taxonomy.manage')));
create policy localities_admin_read on public.localities for select to authenticated using ((select app.has_permission('taxonomy.manage')));
create policy sectors_admin_read on public.sectors for select to authenticated using ((select app.has_permission('taxonomy.manage')));
create policy job_categories_admin_read on public.job_categories for select to authenticated using ((select app.has_permission('taxonomy.manage')));
create policy taxonomy_options_admin_read on public.taxonomy_options for select to authenticated using ((select app.has_permission('taxonomy.manage')));

-- Packages: employers see active purchasable packages; the candidate database is never purchasable.
grant select on public.packages to authenticated;
create policy packages_employer_read on public.packages for select to authenticated
  using (is_active and is_purchasable and (select app.is_employer()));
create policy packages_admin_read on public.packages for select to authenticated
  using ((select app.has_permission('packages.manage')) or (select app.has_permission('payments.read')));

-- Public settings (CV limits, support contacts, policy links) for apps; everything else admin-only.
grant select on public.app_settings to anon, authenticated;
create policy app_settings_public_read on public.app_settings for select to anon, authenticated using (is_public);
create policy app_settings_admin_read on public.app_settings for select to authenticated
  using ((select app.has_permission('content.manage')));

-- ---------------- identity ----------------
grant select on public.profiles to authenticated;
grant update (preferred_language) on public.profiles to authenticated;
create policy profiles_own_read on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy profiles_own_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy profiles_admin_read on public.profiles for select to authenticated
  using ((select app.has_permission('candidates.read')) or (select app.has_permission('employers.read')));

grant select on public.admin_users to authenticated;
create policy admin_users_own_read on public.admin_users for select to authenticated using (user_id = (select auth.uid()));
create policy admin_users_manage_read on public.admin_users for select to authenticated
  using ((select app.has_permission('admins.manage')));

grant select on public.consents to authenticated;
grant insert (user_id, purpose, version, granted) on public.consents to authenticated;
create policy consents_own_read on public.consents for select to authenticated using (user_id = (select auth.uid()));
create policy consents_own_insert on public.consents for insert to authenticated
  with check (user_id = (select auth.uid()) and (select app.is_active_user()));

grant select, delete on public.device_tokens to authenticated;
grant insert (user_id, expo_push_token, platform, app_version) on public.device_tokens to authenticated;
grant update (last_seen_at, app_version, disabled_at) on public.device_tokens to authenticated;
create policy device_tokens_own on public.device_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select on public.notification_preferences to authenticated;
grant update (push_application_updates, push_account, email_new_application, email_job_expiry)
  on public.notification_preferences to authenticated;
create policy notification_preferences_own on public.notification_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------- candidates ----------------
-- Employers have NO access to candidate tables (BRL-10, ARCHITECTURE §5.5). They see only
-- applications.profile_snapshot for their own company's applications.
grant select on public.candidate_profiles to authenticated;
grant update (
  full_name, locality_id, education_code, experience_code, experience_years, availability_code, available_from,
  skill_codes, skills_other, expected_salary_min, expected_salary_max, salary_period, salary_undisclosed,
  shift_codes, sharing_notice_version
) on public.candidate_profiles to authenticated;
create policy candidate_profiles_own_read on public.candidate_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy candidate_profiles_own_update on public.candidate_profiles for update to authenticated
  using (user_id = (select auth.uid()) and (select app.is_candidate()))
  with check (user_id = (select auth.uid()));
-- Admin reads of candidate PII go through a logging RPC (slice S9), not direct table access.

grant select, delete on public.candidate_preferred_categories to authenticated;
grant insert (candidate_id, category_id) on public.candidate_preferred_categories to authenticated;
create policy candidate_categories_own on public.candidate_preferred_categories for all to authenticated
  using (candidate_id = (select auth.uid()))
  with check (candidate_id = (select auth.uid()) and (select app.is_candidate()));

grant select on public.candidate_files to authenticated;
-- Client supplies the id so the storage path {uid}/{id}.{ext} is known before upload.
grant insert (id, candidate_id, storage_path, original_name, mime, size_bytes) on public.candidate_files to authenticated;
grant update (status, deleted_at) on public.candidate_files to authenticated;
-- Owners see all their own file rows (apps filter by status). Postgres also checks the NEW row of an
-- UPDATE against SELECT policies, so hiding deleted rows here would make soft-delete impossible.
create policy candidate_files_own_read on public.candidate_files for select to authenticated
  using (candidate_id = (select auth.uid()));
create policy candidate_files_own_insert on public.candidate_files for insert to authenticated
  with check (candidate_id = (select auth.uid()) and (select app.is_candidate()) and status = 'uploading');
create policy candidate_files_own_update on public.candidate_files for update to authenticated
  using (candidate_id = (select auth.uid()) and (select app.is_candidate()))
  -- Clients may only delete. Activation/replacement (which verifies the stored object) is an RPC in slice S2.
  with check (candidate_id = (select auth.uid()) and status = 'deleted');

grant select, delete on public.saved_jobs to authenticated;
grant insert (candidate_id, job_id) on public.saved_jobs to authenticated;
create policy saved_jobs_own on public.saved_jobs for all to authenticated
  using (candidate_id = (select auth.uid()))
  with check (candidate_id = (select auth.uid()) and (select app.is_candidate()));

-- ---------------- employers ----------------
grant select on public.companies to authenticated;
-- verification_state, account_status and profile_completed_at are never client-writable.
grant insert (name, sector_id, contact_person, contact_email, contact_phone, address_line, locality_id, pincode, website, gstin, logo_path, created_by)
  on public.companies to authenticated;
grant update (name, sector_id, contact_person, contact_email, contact_phone, address_line, locality_id, pincode, website, gstin, logo_path)
  on public.companies to authenticated;
create policy companies_member_read on public.companies for select to authenticated
  using (id in (select app.my_company_ids()));
-- An employer may create exactly one company (unique membership index enforces "one").
create policy companies_employer_insert on public.companies for insert to authenticated
  with check (created_by = (select auth.uid()) and (select app.is_employer()));
create policy companies_member_update on public.companies for update to authenticated
  using (id in (select app.my_company_ids(true)) and (select app.is_employer()))
  with check (id in (select app.my_company_ids(true)));
create policy companies_admin_read on public.companies for select to authenticated
  using ((select app.has_permission('employers.read')));

grant select on public.company_members to authenticated;
create policy company_members_own_read on public.company_members for select to authenticated
  using (user_id = (select auth.uid()));

-- Jobs: employers create and edit DRAFTS of their own active company. All other changes are RPCs.
grant select, delete on public.jobs to authenticated;
grant insert (
  company_id, title, sector_id, category_id, description, vacancies, employment_type_code, salary_disclosed,
  salary_not_disclosed_ack, salary_min, salary_max, salary_period, locality_id, address_text, education_min_code,
  experience_code, shift_codes, shift_timing, working_hours, benefit_codes, benefits_other, skill_codes,
  application_deadline, no_candidate_fees_confirmed, created_by
) on public.jobs to authenticated;
grant update (
  title, sector_id, category_id, description, vacancies, employment_type_code, salary_disclosed,
  salary_not_disclosed_ack, salary_min, salary_max, salary_period, locality_id, address_text, education_min_code,
  experience_code, shift_codes, shift_timing, working_hours, benefit_codes, benefits_other, skill_codes,
  application_deadline, no_candidate_fees_confirmed
) on public.jobs to authenticated;
create policy jobs_member_read on public.jobs for select to authenticated
  using (company_id in (select app.my_company_ids()));
create policy jobs_member_insert_draft on public.jobs for insert to authenticated
  with check (
    company_id in (select app.my_company_ids(true)) and created_by = (select auth.uid())
    and status = 'draft' and (select app.is_employer())
  );
create policy jobs_member_update_draft on public.jobs for update to authenticated
  using (company_id in (select app.my_company_ids(true)) and status = 'draft' and (select app.is_employer()))
  with check (company_id in (select app.my_company_ids(true)) and status = 'draft');
create policy jobs_member_delete_draft on public.jobs for delete to authenticated
  using (company_id in (select app.my_company_ids(true)) and status = 'draft' and (select app.is_employer()));
create policy jobs_admin_read on public.jobs for select to authenticated
  using ((select app.has_permission('jobs.read')));

-- Candidate-facing discovery goes through the view only.
grant select on public.public_jobs to anon, authenticated;

grant select on public.job_versions, public.job_status_history, public.job_daily_stats to authenticated;
create policy job_versions_member_read on public.job_versions for select to authenticated
  using (job_id in (select id from public.jobs where company_id in (select app.my_company_ids())));
create policy job_versions_admin_read on public.job_versions for select to authenticated
  using ((select app.has_permission('jobs.read')));
create policy job_status_history_member_read on public.job_status_history for select to authenticated
  using (job_id in (select id from public.jobs where company_id in (select app.my_company_ids())));
create policy job_status_history_admin_read on public.job_status_history for select to authenticated
  using ((select app.has_permission('jobs.read')));
create policy job_daily_stats_member_read on public.job_daily_stats for select to authenticated
  using (job_id in (select id from public.jobs where company_id in (select app.my_company_ids())));
create policy job_daily_stats_admin_read on public.job_daily_stats for select to authenticated
  using ((select app.has_permission('analytics.view')));

-- ---------------- applications ----------------
-- No client INSERT/UPDATE: apply (S4) and status changes (S8) are RPCs.
grant select on public.applications, public.application_status_history to authenticated;
create policy applications_candidate_read on public.applications for select to authenticated
  using (candidate_id = (select auth.uid()));
-- Suspended companies lose applicant access (D-50): active companies only.
create policy applications_employer_read on public.applications for select to authenticated
  using (company_id in (select app.my_company_ids(true)) and (select app.is_employer()));
create policy application_history_candidate_read on public.application_status_history for select to authenticated
  using (application_id in (select id from public.applications where candidate_id = (select auth.uid())));
create policy application_history_employer_read on public.application_status_history for select to authenticated
  using (application_id in (
    select id from public.applications where company_id in (select app.my_company_ids(true))
  ) and (select app.is_employer()));

-- ---------------- commerce (read-only for clients) ----------------
grant select on public.orders, public.order_items, public.payment_transactions, public.post_credits,
  public.credit_ledger, public.refunds, public.payment_events to authenticated;
create policy orders_member_read on public.orders for select to authenticated
  using (company_id in (select app.my_company_ids()));
create policy orders_admin_read on public.orders for select to authenticated
  using ((select app.has_permission('payments.read')));
create policy order_items_member_read on public.order_items for select to authenticated
  using (order_id in (select id from public.orders where company_id in (select app.my_company_ids())));
create policy order_items_admin_read on public.order_items for select to authenticated
  using ((select app.has_permission('payments.read')));
create policy payment_transactions_member_read on public.payment_transactions for select to authenticated
  using (order_id in (select id from public.orders where company_id in (select app.my_company_ids())));
create policy payment_transactions_admin_read on public.payment_transactions for select to authenticated
  using ((select app.has_permission('payments.read')));
create policy post_credits_member_read on public.post_credits for select to authenticated
  using (company_id in (select app.my_company_ids()));
create policy post_credits_admin_read on public.post_credits for select to authenticated
  using ((select app.has_permission('payments.read')));
create policy credit_ledger_member_read on public.credit_ledger for select to authenticated
  using (post_credit_id in (select id from public.post_credits where company_id in (select app.my_company_ids())));
create policy credit_ledger_admin_read on public.credit_ledger for select to authenticated
  using ((select app.has_permission('payments.read')));
create policy refunds_admin_read on public.refunds for select to authenticated
  using ((select app.has_permission('payments.read')));
create policy payment_events_admin_read on public.payment_events for select to authenticated
  using ((select app.has_permission('payments.read')));

-- ---------------- notifications ----------------
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_own_read on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_own_mark_read on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- notification_outbox, rate_limits, analytics_events: service role only (no client grants, no policies).

-- ---------------- trust & safety ----------------
-- Report creation is an RPC with dedupe + rate limit (slice S4); clients read their own reports.
grant select on public.reports, public.moderation_actions, public.data_requests, public.exports to authenticated;
create policy reports_own_read on public.reports for select to authenticated
  using (reporter_user_id = (select auth.uid()));
create policy reports_admin_read on public.reports for select to authenticated
  using ((select app.has_permission('reports.manage')));
create policy moderation_actions_admin_read on public.moderation_actions for select to authenticated
  using ((select app.has_permission('jobs.moderate')) or (select app.has_permission('reports.manage')));
create policy data_requests_own_read on public.data_requests for select to authenticated
  using (user_id = (select auth.uid()));
create policy data_requests_admin_read on public.data_requests for select to authenticated
  using ((select app.has_permission('data_requests.manage')));
create policy exports_admin_read on public.exports for select to authenticated
  using ((select app.has_permission('audit.read')));
