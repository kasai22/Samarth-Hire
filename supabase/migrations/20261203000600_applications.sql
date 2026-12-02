-- Applications and status history (PRD §10.2–10.3, ARCHITECTURE §5.3).
-- Rows are created only by the apply RPC (slice S4) and changed only by the status RPC (slice S8);
-- these triggers make the rules hold no matter which trusted path writes.

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id),
  -- Denormalised from the job by trigger (never client-supplied) for RLS and inbox queries.
  company_id uuid not null references public.companies (id),
  candidate_id uuid not null references public.candidate_profiles (user_id),
  status public.application_status not null default 'applied',
  -- What the employer sees, frozen at submission (PRD §13.1).
  profile_snapshot jsonb not null,
  cv_file_id uuid references public.candidate_files (id),
  idempotency_key uuid not null,
  applied_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now(),
  employer_viewed_at timestamptz,
  interview_at timestamptz,
  interview_location text check (interview_location is null or length(interview_location) <= 200),
  interview_note text check (interview_note is null or length(interview_note) <= 500),
  -- EMP-013: one application per candidate per job.
  constraint applications_one_per_job unique (job_id, candidate_id),
  constraint applications_idempotency unique (candidate_id, idempotency_key)
);
create index applications_company_idx on public.applications (company_id, job_id, status, applied_at desc);
create index applications_candidate_idx on public.applications (candidate_id, status_changed_at desc);

create table public.application_status_history (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  from_status public.application_status,
  to_status public.application_status not null,
  actor_id uuid,
  actor_kind public.actor_kind not null,
  is_correction boolean not null default false,
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now()
);
create index application_status_history_app_idx on public.application_status_history (application_id, created_at);
create trigger application_status_history_append_only before update or delete on public.application_status_history
  for each row execute function app.forbid_mutation();

-- Standard (non-correction) transitions. Mirrors packages/shared/src/state/application.ts (parity-tested).
create table app.application_transitions (
  from_status public.application_status not null,
  to_status public.application_status not null,
  primary key (from_status, to_status)
);
insert into app.application_transitions (from_status, to_status) values
  ('applied', 'shortlisted'), ('applied', 'contacted'), ('applied', 'interview_scheduled'),
  ('applied', 'selected'), ('applied', 'rejected'),
  ('shortlisted', 'contacted'), ('shortlisted', 'interview_scheduled'), ('shortlisted', 'selected'),
  ('shortlisted', 'rejected'),
  ('contacted', 'interview_scheduled'), ('contacted', 'selected'), ('contacted', 'rejected'),
  ('interview_scheduled', 'interview_scheduled'), ('interview_scheduled', 'selected'),
  ('interview_scheduled', 'rejected');

create function app.enforce_application_rules() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_job record;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'applied' then
      raise exception 'applications start as applied' using errcode = 'check_violation';
    end if;
    select j.company_id, j.status, j.expires_at into v_job from public.jobs j where j.id = new.job_id;
    if v_job.status is distinct from 'active' or v_job.expires_at <= now() then
      raise exception 'job is not accepting applications' using errcode = 'check_violation';
    end if;
    new.company_id := v_job.company_id;
    new.status_changed_at := now();
    return new;
  end if;

  if new.job_id is distinct from old.job_id or new.candidate_id is distinct from old.candidate_id
     or new.company_id is distinct from old.company_id or new.profile_snapshot is distinct from old.profile_snapshot
     or new.applied_at is distinct from old.applied_at or new.cv_file_id is distinct from old.cv_file_id then
    raise exception 'submitted application data cannot change' using errcode = 'insufficient_privilege';
  end if;

  if new.status is distinct from old.status
     or (new.status = 'interview_scheduled' and coalesce(app.ctx('status_change'), 'off') = 'on') then
    if coalesce(app.ctx('is_correction'), 'off') = 'on' then
      if new.status = old.status then
        raise exception 'a correction must change the status' using errcode = 'check_violation';
      end if;
      if app.ctx('note') is null then
        raise exception 'a correction requires a note' using errcode = 'check_violation';
      end if;
    elsif not exists (
      select 1 from app.application_transitions t where t.from_status = old.status and t.to_status = new.status
    ) then
      raise exception 'illegal application transition % -> %', old.status, new.status
        using errcode = 'check_violation';
    end if;
    new.status_changed_at := now();
  end if;
  return new;
end $$;
create trigger applications_enforce before insert or update on public.applications
  for each row execute function app.enforce_application_rules();

create function app.record_application_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.application_status_history (application_id, from_status, to_status, actor_id, actor_kind)
    values (new.id, null, new.status, auth.uid(), 'candidate');
    update public.jobs set has_applications = true where id = new.job_id and not has_applications;
  elsif new.status_changed_at is distinct from old.status_changed_at then
    insert into public.application_status_history
      (application_id, from_status, to_status, actor_id, actor_kind, is_correction, note)
    values (
      new.id, old.status, new.status, auth.uid(),
      coalesce(app.ctx('actor_kind'), 'employer')::public.actor_kind,
      coalesce(app.ctx('is_correction'), 'off') = 'on',
      app.ctx('note')
    );
  end if;
  return null;
end $$;
create trigger applications_status_history after insert or update on public.applications
  for each row execute function app.record_application_status();
