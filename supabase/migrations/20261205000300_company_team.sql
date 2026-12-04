-- Phase E2: company team management (Enterprise brief §5, D-76).
--
-- Invitations are bearer links whose token is shown once and stored only as a SHA-256 hash; they
-- expire after 7 days and can be accepted only by a signed-in employer whose confirmed email matches
-- the invited address. Every membership change is recorded in an append-only event log and audited.
-- Exactly one active owner per company: ownership moves only by transfer. Job, application and billing
-- access now follow the role permission matrix instead of plain membership.

-- ---------------- audit: reason (brief §19) ----------------
alter table audit.audit_log add column reason text check (reason is null or length(reason) <= 1000);

create or replace function app.write_audit(
  p_action text, p_target_type text, p_target_id text, p_before jsonb, p_after jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role public.user_role;
begin
  select p.role into v_role from public.profiles p where p.user_id = v_uid;
  insert into audit.audit_log (actor_id, actor_kind, actor_role, action, target_type, target_id, before, after, request_id, reason)
  values (
    v_uid,
    coalesce(app.ctx('actor_kind')::public.actor_kind, v_role::text::public.actor_kind, 'system'),
    case v_role
      when 'admin' then (select au.admin_role::text from public.admin_users au where au.user_id = v_uid)
      when 'employer' then (select cm.member_role from public.company_members cm where cm.user_id = v_uid)
      else v_role::text
    end,
    p_action, p_target_type, p_target_id, p_before, p_after, app.request_id(),
    left(app.ctx('reason'), 1000)
  );
end $$;

-- ---------------- tables ----------------
create table public.company_invitations (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  -- Ownership is never granted by invitation; it moves by transfer only.
  member_role text not null check (member_role in ('hr_admin', 'recruiter', 'hiring_manager')),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid not null references public.profiles (user_id),
  expires_at timestamptz not null default now() + interval '7 days',
  send_count int not null default 1 check (send_count between 1 and 20),
  last_sent_at timestamptz not null default now(),
  accepted_by uuid references public.profiles (user_id),
  accepted_at timestamptz,
  revoked_by uuid references public.profiles (user_id),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One open invitation per address per company.
create unique index company_invitations_one_pending on public.company_invitations (company_id, email)
  where status = 'pending';
create index company_invitations_email_idx on public.company_invitations (email) where status = 'pending';
create trigger company_invitations_touch before update on public.company_invitations
  for each row execute function app.touch_updated_at();
alter table public.company_invitations enable row level security;

create table public.company_member_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  subject_user_id uuid references public.profiles (user_id) on delete set null,
  subject_email text,
  event text not null check (event in (
    'invited', 'invitation_resent', 'invitation_revoked', 'joined', 'role_changed',
    'deactivated', 'reactivated', 'removed', 'ownership_transferred')),
  from_role text,
  to_role text,
  actor_id uuid,
  created_at timestamptz not null default now()
);
create index company_member_events_company_idx on public.company_member_events (company_id, created_at desc);
create trigger company_member_events_append_only before update or delete on public.company_member_events
  for each row execute function app.forbid_mutation();
alter table public.company_member_events enable row level security;

-- Jobs a recruiter or hiring manager works on besides those they created (D-76).
create table public.job_assignments (
  job_id uuid not null references public.jobs (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  assigned_by uuid references public.profiles (user_id),
  created_at timestamptz not null default now(),
  primary key (job_id, user_id)
);
create index job_assignments_user_idx on public.job_assignments (user_id);
alter table public.job_assignments enable row level security;

-- ---------------- helpers ----------------
/** Lower-case hex SHA-256 of an invitation token. */
create function app.invitation_hash(p_token text) returns text
language sql immutable set search_path = '' as $$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;

create function app.log_member_event(
  p_company uuid, p_subject uuid, p_email text, p_event text, p_from text, p_to text
) returns void
language sql security definer set search_path = '' as $$
  insert into public.company_member_events (company_id, subject_user_id, subject_email, event, from_role, to_role, actor_id)
  values (p_company, p_subject, p_email, p_event, p_from, p_to, auth.uid())
$$;

/** True when the caller created the job or is assigned to it. */
create function app.is_job_assignee(p_job uuid, p_created_by uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_created_by = auth.uid()
      or exists (select 1 from public.job_assignments ja where ja.job_id = p_job and ja.user_id = auth.uid())
$$;

/** May the caller see this job? (jobs.view_all, or own/assigned with a job or applicant role). */
create function app.can_view_job(p_company uuid, p_job uuid, p_created_by uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_company_permission(p_company, 'jobs.view_all', true)
      or ((app.has_company_permission(p_company, 'jobs.manage_assigned', true)
           or app.has_company_permission(p_company, 'applications.view_assigned', true))
          and app.is_job_assignee(p_job, p_created_by))
$$;

/** May the caller edit this job? Active company only (D-50). */
create function app.can_manage_job(p_company uuid, p_job uuid, p_created_by uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_company_permission(p_company, 'jobs.manage_all')
      or (app.has_company_permission(p_company, 'jobs.manage_assigned') and app.is_job_assignee(p_job, p_created_by))
$$;

/** May the caller see the applications of this job? Active company only (D-50). */
create function app.can_view_job_applications(p_company uuid, p_job uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_company_permission(p_company, 'applications.view_all')
      or (app.has_company_permission(p_company, 'applications.view_assigned')
          and exists (
            select 1 from public.jobs j
            where j.id = p_job and j.company_id = p_company and app.is_job_assignee(j.id, j.created_by)))
$$;

create function app.active_owner_count(p_company uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.company_members
  where company_id = p_company and member_role = 'owner' and status = 'active'
$$;

/** Team-management guard: returns the caller's company when they hold team.manage, else raises. */
create function app.require_team_manager() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_company uuid := app.my_company_id();
begin
  perform app.require_employer();
  if v_company is null or not app.has_company_permission(v_company, 'team.manage') then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return v_company;
end $$;

create function app.invitation_json(i public.company_invitations) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'email', i.email, 'role', i.member_role,
    'status', case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end,
    'expires_at', i.expires_at, 'send_count', i.send_count, 'last_sent_at', i.last_sent_at,
    'invited_by', (select ep.full_name from public.employer_profiles ep where ep.user_id = i.invited_by),
    'created_at', i.created_at)
$$;

-- ---------------- invitations ----------------
/**
 * Invites an address to the caller's company (team.manage). Returns {ok, invitation_id, token}: the
 * raw token is returned once, for the server to email, and is never stored.
 * Errors: validation (fields), already_member, already_invited, rate_limited.
 */
create function public.invite_company_member(p_email text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_id uuid;
  v_fields jsonb := '{}'::jsonb;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    v_fields := v_fields || '{"email":"invalid"}';
  end if;
  if coalesce(p_role, '') not in ('hr_admin', 'recruiter', 'hiring_manager') then
    v_fields := v_fields || '{"role":"invalid"}';
  end if;
  if v_fields <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', v_fields);
  end if;
  if exists (
    select 1 from public.company_members cm join auth.users u on u.id = cm.user_id
    where cm.company_id = v_company and lower(u.email) = v_email
  ) then
    return jsonb_build_object('ok', false, 'error', 'already_member');
  end if;
  -- Expire a stale pending invitation so a new one can be issued.
  update public.company_invitations set status = 'expired'
  where company_id = v_company and email = v_email and status = 'pending' and expires_at <= now();
  if exists (select 1 from public.company_invitations
             where company_id = v_company and email = v_email and status = 'pending') then
    return jsonb_build_object('ok', false, 'error', 'already_invited');
  end if;
  if not app.rate_limit('team_invite', v_company::text, 50, interval '1 day') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  insert into public.company_invitations (company_id, email, member_role, token_hash, invited_by)
  values (v_company, v_email, p_role, app.invitation_hash(v_token), auth.uid())
  returning id into v_id;
  perform app.log_member_event(v_company, null, v_email, 'invited', null, p_role);
  perform app.write_audit('team.invited', 'company_invitations', v_id::text, null,
    jsonb_build_object('company_id', v_company, 'email', v_email, 'role', p_role));
  perform app.track_server('team_member_invited', auth.uid());
  return jsonb_build_object('ok', true, 'invitation_id', v_id, 'token', v_token, 'email', v_email);
end $$;

/** Issues a fresh token for a pending invitation and extends it by 7 days (team.manage). */
create function public.resend_company_invitation(p_invitation uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_inv public.company_invitations;
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into v_inv from public.company_invitations
  where id = p_invitation and company_id = v_company for update;
  if v_inv.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_inv.status not in ('pending', 'expired') then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  if v_inv.send_count >= 5 or v_inv.last_sent_at > now() - interval '1 minute' then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  update public.company_invitations set
    token_hash = app.invitation_hash(v_token), status = 'pending',
    expires_at = now() + interval '7 days', send_count = send_count + 1, last_sent_at = now()
  where id = v_inv.id;
  perform app.log_member_event(v_company, null, v_inv.email, 'invitation_resent', null, v_inv.member_role);
  perform app.write_audit('team.invitation_resent', 'company_invitations', v_inv.id::text, null, null);
  return jsonb_build_object('ok', true, 'invitation_id', v_inv.id, 'token', v_token, 'email', v_inv.email);
end $$;

create function public.revoke_company_invitation(p_invitation uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_inv public.company_invitations;
begin
  select * into v_inv from public.company_invitations
  where id = p_invitation and company_id = v_company for update;
  if v_inv.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_inv.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'invalid_state');
  end if;
  update public.company_invitations set status = 'revoked', revoked_by = auth.uid(), revoked_at = now()
  where id = v_inv.id;
  perform app.log_member_event(v_company, null, v_inv.email, 'invitation_revoked', v_inv.member_role, null);
  perform app.write_audit('team.invitation_revoked', 'company_invitations', v_inv.id::text,
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'revoked'));
  return jsonb_build_object('ok', true);
end $$;

/**
 * What an invitation link shows before acceptance. Reveals only the company name and role, and only
 * for a valid, unexpired token. Callable by anyone holding the link (brief §5).
 */
create function public.preview_company_invitation(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inv public.company_invitations;
  v_email text;
begin
  select * into v_inv from public.company_invitations where token_hash = app.invitation_hash(p_token);
  if v_inv.id is null or v_inv.status in ('revoked') then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if v_inv.status = 'accepted' then
    return jsonb_build_object('ok', false, 'error', 'used');
  end if;
  if v_inv.status = 'expired' or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = auth.uid();
  return jsonb_build_object(
    'ok', true,
    'company_name', (select c.name from public.companies c where c.id = v_inv.company_id),
    'role', v_inv.member_role,
    'expires_at', v_inv.expires_at,
    -- Only whether the signed-in account matches; never the invited address itself.
    'email_matches', v_email is not null and v_email = v_inv.email
  );
end $$;

create function app.accept_invitation(v_inv public.company_invitations) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_user auth.users;
  v_company_status public.account_status;
begin
  select * into v_user from auth.users where id = v_uid;
  if v_inv.id is null or v_inv.status = 'revoked' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if v_inv.status = 'accepted' then
    return jsonb_build_object('ok', false, 'error', 'used');
  end if;
  if v_inv.status = 'expired' or v_inv.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;
  if v_user.email_confirmed_at is null or lower(v_user.email) <> v_inv.email then
    return jsonb_build_object('ok', false, 'error', 'email_mismatch');
  end if;
  if exists (select 1 from public.company_members where user_id = v_uid) then
    return jsonb_build_object('ok', false, 'error', 'already_member');
  end if;
  select c.account_status into v_company_status from public.companies c where c.id = v_inv.company_id;
  if v_company_status <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'company_unavailable');
  end if;

  insert into public.company_members (company_id, user_id, member_role, invited_by)
  values (v_inv.company_id, v_uid, v_inv.member_role, v_inv.invited_by);
  update public.company_invitations set status = 'accepted', accepted_by = v_uid, accepted_at = now()
  where id = v_inv.id;
  perform app.log_member_event(v_inv.company_id, v_uid, v_inv.email, 'joined', null, v_inv.member_role);
  perform app.write_audit('team.joined', 'company_members', v_uid::text, null,
    jsonb_build_object('company_id', v_inv.company_id, 'role', v_inv.member_role, 'invitation_id', v_inv.id));
  perform app.notify_inbox(v_inv.invited_by, 'team_invitation_accepted',
    jsonb_build_object('company_id', v_inv.company_id), '/team', 'team_joined:' || v_inv.id);
  perform app.track_server('team_member_joined', v_uid);
  return jsonb_build_object('ok', true, 'company_id', v_inv.company_id, 'role', v_inv.member_role);
end $$;

/** Accepts an invitation link: the signed-in employer's confirmed email must match. */
create function public.accept_company_invitation(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_inv public.company_invitations;
begin
  perform app.require_employer();
  select * into v_inv from public.company_invitations
  where token_hash = app.invitation_hash(p_token) for update;
  return app.accept_invitation(v_inv);
end $$;

/**
 * Accepts a pending invitation addressed to the caller's own confirmed email (shown on onboarding to
 * people who registered without opening the link). Email ownership is the authority here.
 */
create function public.accept_my_invitation(p_invitation uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_inv public.company_invitations;
begin
  perform app.require_employer();
  select i.* into v_inv from public.company_invitations i
  join auth.users u on u.id = auth.uid() and lower(u.email) = i.email
  where i.id = p_invitation for update of i;
  return app.accept_invitation(v_inv);
end $$;

-- ---------------- members ----------------
create function app.target_member(p_company uuid, p_user uuid) returns public.company_members
language sql stable security definer set search_path = '' as $$
  select * from public.company_members where company_id = p_company and user_id = p_user
$$;

/** Changes a member's role (team.manage). Owner is never assigned here: use transfer. */
create function public.set_company_member_role(p_user uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_cm public.company_members := app.target_member(v_company, p_user);
begin
  if v_cm.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if coalesce(p_role, '') not in ('hr_admin', 'recruiter', 'hiring_manager') then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"role":"invalid"}'::jsonb);
  end if;
  if v_cm.member_role = 'owner' then
    return jsonb_build_object('ok', false, 'error', 'owner_protected');
  end if;
  if v_cm.member_role = p_role then
    return jsonb_build_object('ok', true);
  end if;
  update public.company_members set member_role = p_role where company_id = v_company and user_id = p_user;
  perform app.log_member_event(v_company, p_user, null, 'role_changed', v_cm.member_role, p_role);
  perform app.write_audit('team.role_changed', 'company_members', p_user::text,
    jsonb_build_object('role', v_cm.member_role), jsonb_build_object('role', p_role));
  perform app.notify_inbox(p_user, 'team_role_changed', jsonb_build_object('role', p_role), '/dashboard',
    'team_role:' || p_user || ':' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true);
end $$;

/** Deactivates or reactivates a member (team.manage). The owner and the caller are protected. */
create function public.set_company_member_active(p_user uuid, p_active boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_cm public.company_members := app.target_member(v_company, p_user);
  v_to text := case when p_active then 'active' else 'deactivated' end;
begin
  if v_cm.user_id is null or p_active is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_cm.member_role = 'owner' or p_user = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'owner_protected');
  end if;
  if v_cm.status = v_to then
    return jsonb_build_object('ok', true);
  end if;
  update public.company_members
  set status = v_to, deactivated_at = case when p_active then null else now() end
  where company_id = v_company and user_id = p_user;
  perform app.log_member_event(v_company, p_user, null,
    case when p_active then 'reactivated' else 'deactivated' end, v_cm.member_role, v_cm.member_role);
  perform app.write_audit(case when p_active then 'team.reactivated' else 'team.deactivated' end,
    'company_members', p_user::text, jsonb_build_object('status', v_cm.status), jsonb_build_object('status', v_to));
  return jsonb_build_object('ok', true);
end $$;

/**
 * Removes a member from the company (team.manage). Their jobs stay with the company; assignments are
 * dropped. The owner and the caller cannot be removed.
 */
create function public.remove_company_member(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_cm public.company_members := app.target_member(v_company, p_user);
begin
  if v_cm.user_id is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_cm.member_role = 'owner' or p_user = auth.uid() then
    return jsonb_build_object('ok', false, 'error', 'owner_protected');
  end if;
  delete from public.job_assignments ja using public.jobs j
  where ja.job_id = j.id and j.company_id = v_company and ja.user_id = p_user;
  delete from public.company_members where company_id = v_company and user_id = p_user;
  perform app.log_member_event(v_company, p_user, null, 'removed', v_cm.member_role, null);
  perform app.write_audit('team.removed', 'company_members', p_user::text,
    jsonb_build_object('company_id', v_company, 'role', v_cm.member_role, 'status', v_cm.status), null);
  return jsonb_build_object('ok', true);
end $$;

/**
 * Transfers ownership to another active member (owner only). The previous owner becomes HR Admin, so
 * the company always has exactly one active owner.
 */
create function public.transfer_company_ownership(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := app.require_team_manager();
  v_me uuid := auth.uid();
  v_target public.company_members := app.target_member(v_company, p_user);
begin
  if app.my_company_role(v_company) <> 'owner' then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if v_target.user_id is null or p_user = v_me then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_target.status <> 'active'
     or not exists (select 1 from public.profiles p where p.user_id = p_user and p.account_status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'member_inactive');
  end if;
  perform 1 from public.company_members where company_id = v_company for update;
  update public.company_members set member_role = 'hr_admin' where company_id = v_company and user_id = v_me;
  update public.company_members set member_role = 'owner' where company_id = v_company and user_id = p_user;
  perform app.log_member_event(v_company, p_user, null, 'ownership_transferred', v_target.member_role, 'owner');
  perform app.write_audit('team.ownership_transferred', 'companies', v_company::text,
    jsonb_build_object('owner', v_me), jsonb_build_object('owner', p_user));
  perform app.notify_inbox(p_user, 'team_ownership_received', '{}'::jsonb, '/team',
    'team_owner:' || v_company || ':' || p_user || ':' || extract(epoch from now())::bigint);
  return jsonb_build_object('ok', true);
end $$;

-- Database backstop for the one-owner rule (brief §5: last-owner protection).
create function app.guard_company_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_company uuid := case when tg_op = 'DELETE' then old.company_id else new.company_id end;
  v_owners int := app.active_owner_count(v_company);
begin
  -- Deletes happen only by cascade (account or company deletion); RPCs never delete the owner.
  if exists (select 1 from public.companies c where c.id = v_company)
     and (v_owners > 1 or (v_owners = 0 and tg_op <> 'DELETE')) then
    raise exception 'company must have exactly one active owner' using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger company_members_one_owner
  after insert or update or delete on public.company_members
  deferrable initially deferred
  for each row execute function app.guard_company_owner();

/** Assigns team members to a job (jobs.manage_all, or the job's creator with jobs.manage_assigned). */
create function public.set_job_assignees(p_job uuid, p_users uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_job public.jobs;
  v_users uuid[] := coalesce(p_users, '{}');
begin
  perform app.require_employer();
  select * into v_job from public.jobs where id = p_job;
  if v_job.id is null or not app.can_manage_job(v_job.company_id, v_job.id, v_job.created_by) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  if cardinality(v_users) > 25 then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"assignees":"too_many"}'::jsonb);
  end if;
  if exists (
    select 1 from unnest(v_users) u
    where not exists (
      select 1 from public.company_members cm
      where cm.company_id = v_job.company_id and cm.user_id = u and cm.status = 'active'
        and cm.member_role in ('recruiter', 'hiring_manager'))
  ) then
    return jsonb_build_object('ok', false, 'error', 'validation', 'fields', '{"assignees":"invalid"}'::jsonb);
  end if;
  delete from public.job_assignments where job_id = p_job and user_id <> all (v_users);
  insert into public.job_assignments (job_id, user_id, assigned_by)
  select p_job, u, auth.uid() from unnest(v_users) u
  on conflict do nothing;
  perform app.write_audit('job.assignees_set', 'jobs', p_job::text, null, jsonb_build_object('assignees', to_jsonb(v_users)));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------- reads ----------------
/** Team members, pending invitations and the caller's own abilities (team.view). */
create function public.company_team() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_company uuid := app.my_company_id();
begin
  perform app.require_employer();
  if v_company is null or not app.has_company_permission(v_company, 'team.view', true) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', cm.user_id, 'full_name', ep.full_name, 'email', u.email, 'role', cm.member_role,
        'status', cm.status, 'joined_at', cm.created_at, 'deactivated_at', cm.deactivated_at,
        'last_sign_in_at', u.last_sign_in_at, 'is_me', cm.user_id = auth.uid(),
        'assigned_jobs', (select count(*) from public.job_assignments ja join public.jobs j on j.id = ja.job_id
                          where ja.user_id = cm.user_id and j.company_id = v_company))
        order by (cm.member_role = 'owner') desc, cm.status, ep.full_name)
      from public.company_members cm
      join public.employer_profiles ep on ep.user_id = cm.user_id
      join auth.users u on u.id = cm.user_id
      where cm.company_id = v_company), '[]'::jsonb),
    -- Only team managers see who is invited.
    'invitations', case when app.has_company_permission(v_company, 'team.manage', true) then coalesce((
      select jsonb_agg(app.invitation_json(i) order by i.created_at desc)
      from public.company_invitations i
      where i.company_id = v_company and i.status in ('pending', 'expired')), '[]'::jsonb)
      else '[]'::jsonb end
  );
end $$;

/** Company activity: team and verification events (activity.view; suspended companies keep it). */
create function public.company_activity(p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_company uuid := app.my_company_id();
begin
  perform app.require_employer();
  if v_company is null or not app.has_company_permission(v_company, 'activity.view', true) then
    raise exception 'forbidden' using errcode = 'insufficient_privilege';
  end if;
  return coalesce((
    select jsonb_agg(s.x order by s.at desc)
    from (
      select e.created_at as at, jsonb_build_object(
        'kind', 'team', 'event', e.event, 'from', e.from_role, 'to', e.to_role,
        'subject', coalesce((select ep.full_name from public.employer_profiles ep where ep.user_id = e.subject_user_id), e.subject_email),
        'actor', (select ep.full_name from public.employer_profiles ep where ep.user_id = e.actor_id),
        'at', e.created_at) as x
      from public.company_member_events e where e.company_id = v_company
      union all
      select v.created_at, jsonb_build_object(
        'kind', 'verification', 'event', v.to_state::text, 'from', v.from_state::text, 'to', v.to_state::text,
        'subject', null,
        'actor', case when v.actor_kind = 'admin' then null
                      else (select ep.full_name from public.employer_profiles ep where ep.user_id = v.actor_id) end,
        'actor_kind', v.actor_kind, 'at', v.created_at)
      from public.company_verification_events v where v.company_id = v_company
      order by 1 desc
      limit greatest(1, least(coalesce(p_limit, 100), 500))
    ) s
  ), '[]'::jsonb);
end $$;

-- employer_me now also returns pending invitations addressed to the caller's confirmed email.
create or replace function public.employer_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := app.require_employer();
  v_user auth.users;
  v_ep public.employer_profiles;
  v_cm public.company_members;
  v_suspended boolean;
begin
  select * into v_user from auth.users where id = v_uid;
  select * into v_ep from public.employer_profiles where user_id = v_uid;
  select * into v_cm from public.company_members where user_id = v_uid;
  select c.account_status <> 'active' into v_suspended from public.companies c where c.id = v_cm.company_id;
  return jsonb_build_object(
    'user_id', v_uid,
    'email', v_user.email,
    'email_verified', v_user.email_confirmed_at is not null,
    'full_name', v_ep.full_name,
    'mobile', v_ep.mobile_e164,
    'mobile_verified', v_ep.mobile_verified_at is not null,
    'company', case when v_cm.company_id is not null then app.company_json(v_cm.company_id) end,
    'role', v_cm.member_role,
    'member_status', v_cm.status,
    'company_suspended', coalesce(v_suspended, false),
    'permissions', coalesce((
      select jsonb_agg(rp.permission order by rp.permission)
      from public.company_role_permissions rp
      where rp.member_role = v_cm.member_role and v_cm.status = 'active'
    ), '[]'::jsonb),
    'invitations', case when v_cm.company_id is null and v_user.email_confirmed_at is not null then coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'company_name', c.name, 'role', i.member_role,
                                          'expires_at', i.expires_at) order by i.created_at desc)
      from public.company_invitations i join public.companies c on c.id = i.company_id
      where i.email = lower(v_user.email) and i.status = 'pending' and i.expires_at > now()
        and c.account_status = 'active'), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;

-- ---------------- RLS: permission-based access (D-76) ----------------
-- Team tables are read through RPCs; members may read their own assignments.
grant select on public.job_assignments to authenticated;
create policy job_assignments_member_read on public.job_assignments for select to authenticated
  using (user_id = (select auth.uid())
         or exists (select 1 from public.jobs j where j.id = job_id
                    and (select app.has_company_permission(j.company_id, 'jobs.view_all', true))));
create policy job_assignments_admin_read on public.job_assignments for select to authenticated
  using ((select app.has_permission('jobs.read')));
create policy company_invitations_admin_read on public.company_invitations for select to authenticated
  using ((select app.has_permission('employers.read')));
-- Never the token hash: admins read invitation details only.
grant select (id, company_id, email, member_role, status, invited_by, expires_at, send_count, last_sent_at,
  accepted_by, accepted_at, revoked_by, revoked_at, created_at, updated_at) on public.company_invitations to authenticated;
grant select on public.company_member_events to authenticated;
create policy company_member_events_member_read on public.company_member_events for select to authenticated
  using ((select app.has_company_permission(company_id, 'activity.view', true)));
create policy company_member_events_admin_read on public.company_member_events for select to authenticated
  using ((select app.has_permission('employers.read')));

-- Members see their colleagues' membership rows (names come from company_team()).
drop policy company_members_own_read on public.company_members;
create policy company_members_read on public.company_members for select to authenticated
  using (user_id = (select auth.uid()) or (select app.has_company_permission(company_id, 'team.view', true)));
create policy company_members_admin_read on public.company_members for select to authenticated
  using ((select app.has_permission('employers.read')));

drop policy jobs_member_read on public.jobs;
drop policy jobs_member_insert_draft on public.jobs;
drop policy jobs_member_update_draft on public.jobs;
drop policy jobs_member_delete_draft on public.jobs;
create policy jobs_member_read on public.jobs for select to authenticated
  using ((select app.can_view_job(company_id, id, created_by)));
create policy jobs_member_insert_draft on public.jobs for insert to authenticated
  with check (
    created_by = (select auth.uid()) and status = 'draft'
    and (select app.has_company_permission(company_id, 'jobs.create'))
  );
create policy jobs_member_update_draft on public.jobs for update to authenticated
  using (status = 'draft' and (select app.can_manage_job(company_id, id, created_by)))
  with check (status = 'draft' and (select app.can_manage_job(company_id, id, created_by)));
create policy jobs_member_delete_draft on public.jobs for delete to authenticated
  using (status = 'draft' and (select app.can_manage_job(company_id, id, created_by)));

drop policy job_versions_member_read on public.job_versions;
drop policy job_status_history_member_read on public.job_status_history;
drop policy job_daily_stats_member_read on public.job_daily_stats;
create policy job_versions_member_read on public.job_versions for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id and app.can_view_job(j.company_id, j.id, j.created_by)));
create policy job_status_history_member_read on public.job_status_history for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id and app.can_view_job(j.company_id, j.id, j.created_by)));
create policy job_daily_stats_member_read on public.job_daily_stats for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id and app.can_view_job(j.company_id, j.id, j.created_by)));

-- Applicants: active companies only (D-50), by applicant permission.
drop policy applications_employer_read on public.applications;
drop policy application_history_employer_read on public.application_status_history;
create policy applications_employer_read on public.applications for select to authenticated
  using ((select app.can_view_job_applications(company_id, job_id)));
create policy application_history_employer_read on public.application_status_history for select to authenticated
  using (exists (select 1 from public.applications a
                 where a.id = application_id and app.can_view_job_applications(a.company_id, a.job_id)));

-- Billing: billing.view (kept while suspended, D-92).
drop policy orders_member_read on public.orders;
drop policy order_items_member_read on public.order_items;
drop policy payment_transactions_member_read on public.payment_transactions;
drop policy post_credits_member_read on public.post_credits;
drop policy credit_ledger_member_read on public.credit_ledger;
create policy orders_member_read on public.orders for select to authenticated
  using ((select app.has_company_permission(company_id, 'billing.view', true)));
create policy order_items_member_read on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id
                 and app.has_company_permission(o.company_id, 'billing.view', true)));
create policy payment_transactions_member_read on public.payment_transactions for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id
                 and app.has_company_permission(o.company_id, 'billing.view', true)));
create policy post_credits_member_read on public.post_credits for select to authenticated
  using ((select app.has_company_permission(company_id, 'billing.view', true)));
create policy credit_ledger_member_read on public.credit_ledger for select to authenticated
  using (exists (select 1 from public.post_credits pc where pc.id = post_credit_id
                 and app.has_company_permission(pc.company_id, 'billing.view', true)));

-- ---------------- privileges ----------------
revoke execute on function app.invitation_hash(text), app.log_member_event(uuid, uuid, text, text, text, text),
  app.active_owner_count(uuid), app.require_team_manager(), app.invitation_json(public.company_invitations),
  app.accept_invitation(public.company_invitations), app.target_member(uuid, uuid), app.guard_company_owner()
  from public, anon, authenticated;
revoke execute on function app.is_job_assignee(uuid, uuid), app.can_view_job(uuid, uuid, uuid),
  app.can_manage_job(uuid, uuid, uuid), app.can_view_job_applications(uuid, uuid) from public, anon;
-- RLS policies call these.
grant execute on function app.is_job_assignee(uuid, uuid), app.can_view_job(uuid, uuid, uuid),
  app.can_manage_job(uuid, uuid, uuid), app.can_view_job_applications(uuid, uuid) to authenticated;
revoke execute on function public.invite_company_member(text, text), public.resend_company_invitation(uuid),
  public.revoke_company_invitation(uuid), public.accept_company_invitation(text), public.accept_my_invitation(uuid),
  public.set_company_member_role(uuid, text), public.set_company_member_active(uuid, boolean),
  public.remove_company_member(uuid), public.transfer_company_ownership(uuid), public.set_job_assignees(uuid, uuid[]),
  public.company_team(), public.company_activity(int), public.preview_company_invitation(text)
  from public, anon;
grant execute on function public.invite_company_member(text, text), public.resend_company_invitation(uuid),
  public.revoke_company_invitation(uuid), public.accept_company_invitation(text), public.accept_my_invitation(uuid),
  public.set_company_member_role(uuid, text), public.set_company_member_active(uuid, boolean),
  public.remove_company_member(uuid), public.transfer_company_ownership(uuid), public.set_job_assignees(uuid, uuid[]),
  public.company_team(), public.company_activity(int), public.preview_company_invitation(text)
  to authenticated;
-- The invitation page is reachable before sign-in.
grant execute on function public.preview_company_invitation(text) to anon;
grant all on public.company_invitations, public.company_member_events, public.job_assignments to service_role;
grant execute on all functions in schema app to service_role;
