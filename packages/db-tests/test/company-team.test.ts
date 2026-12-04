// Enterprise Phase E2: company team invitations, roles, deactivation, ownership transfer, job
// assignments and permission-based access to jobs, applicants and billing (brief §5, D-76).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, createAuthUser, rejects, rows } from '../src/harness';
import {
  addMember,
  claims,
  makeApplication,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, unknown>;
const rpc = async (userId: string | null, sql: string, params: unknown[] = []) =>
  as(
    db,
    userId ? claims.user(userId) : { role: 'anon' },
    async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r,
    { commit: true },
  );
const read = async <T = Json>(userId: string, sql: string, params: unknown[] = []) =>
  as(db, claims.user(userId), (tx) => rows<T>(tx, sql, params));

let n = 0;
const email = () => `invitee${++n}.${Math.random().toString(36).slice(2, 8)}@example.test`;
const employerWithEmail = (address: string, confirmed = true) =>
  createAuthUser(db, { email: address }).then(async (id) => {
    if (!confirmed) await db.query(`update auth.users set email_confirmed_at = null where id = $1`, [id]);
    return id;
  });

async function invite(owner: string, address: string, role = 'recruiter') {
  return rpc(owner, `select public.invite_company_member($1, $2) as r`, [address, role]);
}

describe('invitations', () => {
  it('stores only a token hash, previews safely and joins on acceptance with a matching email', async () => {
    const emp = await makeEmployer(db);
    const address = email();
    const res = await invite(emp.userId, address.toUpperCase(), 'hr_admin');
    expect(res).toMatchObject({ ok: true, email: address });
    const token = res.token as string;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const stored = await db.query<{ token_hash: string }>(
      `select token_hash from public.company_invitations where id = $1`,
      [res.invitation_id],
    );
    expect(stored.rows[0]!.token_hash).not.toBe(token);
    expect(stored.rows[0]!.token_hash).toMatch(/^[0-9a-f]{64}$/);

    // Anyone with the link sees the company and role only — never the invited address.
    const preview = await rpc(null, `select public.preview_company_invitation($1) as r`, [token]);
    expect(preview).toMatchObject({ ok: true, role: 'hr_admin', email_matches: false });
    expect(JSON.stringify(preview)).not.toContain(address);
    expect(await rpc(null, `select public.preview_company_invitation('nope') as r`)).toMatchObject({
      ok: false,
      error: 'invalid',
    });

    // Someone else signed in cannot accept it.
    const stranger = await employerWithEmail(email());
    expect(await rpc(stranger, `select public.accept_company_invitation($1) as r`, [token])).toMatchObject({
      ok: false,
      error: 'email_mismatch',
    });

    const invitee = await employerWithEmail(address);
    expect(await rpc(invitee, `select public.preview_company_invitation($1) as r`, [token])).toMatchObject({
      email_matches: true,
    });
    expect(await rpc(invitee, `select public.accept_company_invitation($1) as r`, [token])).toMatchObject({
      ok: true,
      company_id: emp.companyId,
      role: 'hr_admin',
    });
    const me = await rpc(invitee, `select public.employer_me() as r`);
    expect(me).toMatchObject({ role: 'hr_admin', member_status: 'active' });
    expect((me.company as Json).id).toBe(emp.companyId);

    // Single use.
    expect(await rpc(invitee, `select public.accept_company_invitation($1) as r`, [token])).toMatchObject({
      ok: false,
      error: 'used',
    });
    const events = await db.query<{ event: string }>(
      `select event from public.company_member_events where company_id = $1 order by created_at, event`,
      [emp.companyId],
    );
    expect(events.rows.map((r) => r.event).sort()).toEqual(['invited', 'joined']);
    const audit = await db.query<{ action: string }>(
      `select action from audit.audit_log where action like 'team.%' and (after ->> 'company_id') = $1::text`,
      [emp.companyId],
    );
    expect(audit.rows.map((r) => r.action).sort()).toEqual(['team.invited', 'team.joined']);
    // The inviter is told in their inbox.
    const inbox = await db.query(`select 1 from public.notifications where user_id = $1 and type = 'team_invitation_accepted'`, [
      emp.userId,
    ]);
    expect(inbox.rows).toHaveLength(1);
  });

  it('refuses unconfirmed emails, expired, revoked and duplicate invitations', async () => {
    const emp = await makeEmployer(db);
    const address = email();
    const first = await invite(emp.userId, address);
    expect(await invite(emp.userId, address)).toMatchObject({ ok: false, error: 'already_invited' });

    const unconfirmed = await employerWithEmail(address, false);
    expect(await rpc(unconfirmed, `select public.accept_company_invitation($1) as r`, [first.token])).toMatchObject({
      ok: false,
      error: 'email_mismatch',
    });

    await db.query(`update public.company_invitations set expires_at = now() - interval '1 minute' where id = $1`, [
      first.invitation_id,
    ]);
    expect(await rpc(null, `select public.preview_company_invitation($1) as r`, [first.token])).toMatchObject({
      error: 'expired',
    });
    // An expired invitation can be resent: new token, old one dead.
    await db.query(`update public.company_invitations set last_sent_at = now() - interval '2 minutes' where id = $1`, [
      first.invitation_id,
    ]);
    const resent = await rpc(emp.userId, `select public.resend_company_invitation($1) as r`, [first.invitation_id]);
    expect(resent).toMatchObject({ ok: true });
    expect(resent.token).not.toBe(first.token);
    expect(await rpc(null, `select public.preview_company_invitation($1) as r`, [first.token])).toMatchObject({
      error: 'invalid',
    });
    // Resending again within a minute is throttled.
    expect(await rpc(emp.userId, `select public.resend_company_invitation($1) as r`, [first.invitation_id])).toMatchObject({
      ok: false,
      error: 'rate_limited',
    });

    expect(await rpc(emp.userId, `select public.revoke_company_invitation($1) as r`, [first.invitation_id])).toMatchObject({
      ok: true,
    });
    expect(await rpc(null, `select public.preview_company_invitation($1) as r`, [resent.token])).toMatchObject({
      error: 'invalid',
    });
  });

  it('validates input, never invites as owner and blocks existing members', async () => {
    const emp = await makeEmployer(db);
    expect(await invite(emp.userId, 'not-an-email', 'owner')).toMatchObject({
      ok: false,
      error: 'validation',
      fields: { email: 'invalid', role: 'invalid' },
    });
    const ownerEmail = (await db.query<{ email: string }>(`select email from auth.users where id = $1`, [emp.userId]))
      .rows[0]!.email;
    expect(await invite(emp.userId, ownerEmail)).toMatchObject({ ok: false, error: 'already_member' });
  });

  it('a person in another company cannot join a second one', async () => {
    const a = await makeEmployer(db);
    const b = await makeEmployer(db);
    const bEmail = (await db.query<{ email: string }>(`select email from auth.users where id = $1`, [b.userId])).rows[0]!
      .email;
    const res = await invite(a.userId, bEmail);
    expect(await rpc(b.userId, `select public.accept_company_invitation($1) as r`, [res.token])).toMatchObject({
      ok: false,
      error: 'already_member',
    });
  });

  it('lists pending invitations on employer_me and accepts by id for the matching email only', async () => {
    const emp = await makeEmployer(db);
    const address = email();
    const res = await invite(emp.userId, address, 'hiring_manager');
    const invitee = await employerWithEmail(address);
    const me = await rpc(invitee, `select public.employer_me() as r`);
    expect(me.invitations).toEqual([expect.objectContaining({ id: res.invitation_id, role: 'hiring_manager' })]);

    const other = await employerWithEmail(email());
    expect(await rpc(other, `select public.accept_my_invitation($1) as r`, [res.invitation_id])).toMatchObject({
      ok: false,
      error: 'invalid',
    });
    expect(await rpc(invitee, `select public.accept_my_invitation($1) as r`, [res.invitation_id])).toMatchObject({
      ok: true,
      role: 'hiring_manager',
    });
  });

  it('only team managers invite; clients never see token hashes', async () => {
    const emp = await makeEmployer(db);
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    await rejects(invite(hr, email()), /forbidden/);
    await invite(emp.userId, email());
    await as(db, claims.user(emp.userId), async (tx) => {
      await expect(tx.query(`select token_hash from public.company_invitations`)).rejects.toThrow(/permission denied/);
    });
  });
});

describe('members', () => {
  it('changes roles, deactivates, reactivates and removes members with history', async () => {
    const emp = await makeEmployer(db);
    const rec = await addMember(db, emp.companyId, 'recruiter');
    expect(await rpc(emp.userId, `select public.set_company_member_role($1, 'hiring_manager') as r`, [rec])).toMatchObject({
      ok: true,
    });
    expect((await rpc(rec, `select public.employer_me() as r`)).role).toBe('hiring_manager');

    expect(await rpc(emp.userId, `select public.set_company_member_active($1, false) as r`, [rec])).toMatchObject({ ok: true });
    const me = await rpc(rec, `select public.employer_me() as r`);
    expect(me).toMatchObject({ member_status: 'deactivated', permissions: [] });
    // A deactivated member cannot use any company RPC.
    await rejects(rpc(rec, `select public.company_team() as r`), /forbidden/);

    expect(await rpc(emp.userId, `select public.set_company_member_active($1, true) as r`, [rec])).toMatchObject({ ok: true });
    const team = await rpc(rec, `select public.company_team() as r`);
    expect((team.members as Json[]).map((m) => m.role).sort()).toEqual(['hiring_manager', 'owner']);
    expect(team.invitations).toEqual([]); // hiring managers do not see invitations

    expect(await rpc(emp.userId, `select public.remove_company_member($1) as r`, [rec])).toMatchObject({ ok: true });
    expect((await rpc(rec, `select public.employer_me() as r`)).company).toBeNull();

    const activity = (await rpc(emp.userId, `select public.company_activity() as r`)) as unknown as Json[];
    const teamEvents = activity.filter((a) => a.kind === 'team').map((a) => a.event);
    expect(teamEvents).toEqual(
      expect.arrayContaining(['role_changed', 'deactivated', 'reactivated', 'removed']),
    );
  });

  it('protects the owner and the caller; ownership moves only by transfer', async () => {
    const emp = await makeEmployer(db);
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    const inactive = await addMember(db, emp.companyId, 'recruiter', { status: 'deactivated' });
    expect(await rpc(emp.userId, `select public.set_company_member_role($1, 'recruiter') as r`, [emp.userId])).toMatchObject({
      error: 'owner_protected',
    });
    expect(await rpc(emp.userId, `select public.set_company_member_active($1, false) as r`, [emp.userId])).toMatchObject({
      error: 'owner_protected',
    });
    expect(await rpc(emp.userId, `select public.remove_company_member($1) as r`, [emp.userId])).toMatchObject({
      error: 'owner_protected',
    });
    expect(await rpc(emp.userId, `select public.set_company_member_role($1, 'owner') as r`, [hr])).toMatchObject({
      error: 'validation',
    });
    // HR Admin cannot manage the team (owner only).
    await rejects(rpc(hr, `select public.set_company_member_role($1, 'recruiter') as r`, [inactive]), /forbidden/);
    expect(await rpc(emp.userId, `select public.transfer_company_ownership($1) as r`, [inactive])).toMatchObject({
      error: 'member_inactive',
    });

    expect(await rpc(emp.userId, `select public.transfer_company_ownership($1) as r`, [hr])).toMatchObject({ ok: true });
    expect((await rpc(hr, `select public.employer_me() as r`)).role).toBe('owner');
    expect((await rpc(emp.userId, `select public.employer_me() as r`)).role).toBe('hr_admin');
    // The former owner lost team.manage.
    await rejects(rpc(emp.userId, `select public.transfer_company_ownership($1) as r`, [hr]), /forbidden/);
  });

  it('the database refuses a second active owner or none', async () => {
    const emp = await makeEmployer(db);
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    await expect(
      db.query(`update public.company_members set member_role = 'owner' where user_id = $1`, [hr]),
    ).rejects.toThrow(/exactly one active owner/);
    await expect(
      db.query(`update public.company_members set status = 'deactivated' where user_id = $1`, [emp.userId]),
    ).rejects.toThrow(/exactly one active owner/);
  });

  it('clients cannot write memberships directly', async () => {
    const emp = await makeEmployer(db);
    const rec = await addMember(db, emp.companyId, 'recruiter');
    await as(db, claims.user(emp.userId), async (tx) => {
      await expect(
        tx.query(`update public.company_members set member_role = 'hr_admin' where user_id = $1`, [rec]),
      ).rejects.toThrow(/permission denied/);
    });
  });
});

describe('permission-based access to jobs, applicants and billing', () => {
  it('recruiters and hiring managers see only their own or assigned jobs and applicants', async () => {
    const emp = await makeEmployer(db);
    const rec = await addMember(db, emp.companyId, 'recruiter');
    const hm = await addMember(db, emp.companyId, 'hiring_manager');
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    const jobA = await makeJob(db, emp, { activate: true });
    const jobB = await makeJob(db, emp, { activate: true });
    const cand = await makeCompleteCandidate(db);
    await makeApplication(db, jobA, cand);

    const jobsSeen = async (u: string) =>
      (await read<{ id: string }>(u, `select id from public.jobs where company_id = $1`, [emp.companyId])).map((r) => r.id);
    const appsSeen = async (u: string) =>
      (await read(u, `select id from public.applications where company_id = $1`, [emp.companyId])).length;

    expect((await jobsSeen(hr)).sort()).toEqual([jobA, jobB].sort());
    expect(await appsSeen(hr)).toBe(1);
    expect(await jobsSeen(rec)).toEqual([]);
    expect(await appsSeen(rec)).toBe(0);
    expect(await jobsSeen(hm)).toEqual([]);

    // Hiring managers cannot assign; the owner can, to recruiters and hiring managers only.
    await rejects(rpc(hm, `select public.set_job_assignees($1, $2) as r`, [jobA, [hm]]), /forbidden/);
    expect(await rpc(emp.userId, `select public.set_job_assignees($1, $2) as r`, [jobA, [hr]])).toMatchObject({
      error: 'validation',
    });
    expect(await rpc(emp.userId, `select public.set_job_assignees($1, $2) as r`, [jobA, [rec, hm]])).toMatchObject({
      ok: true,
    });
    expect(await jobsSeen(rec)).toEqual([jobA]);
    expect(await appsSeen(rec)).toBe(1);
    expect(await jobsSeen(hm)).toEqual([jobA]);
    expect(await appsSeen(hm)).toBe(1);

    // Unassigning removes access.
    expect(await rpc(emp.userId, `select public.set_job_assignees($1, $2) as r`, [jobA, [rec]])).toMatchObject({ ok: true });
    expect(await jobsSeen(hm)).toEqual([]);
    expect(await appsSeen(hm)).toBe(0);
  });

  it('job drafts follow jobs.create / manage permissions', async () => {
    const emp = await makeEmployer(db);
    const hm = await addMember(db, emp.companyId, 'hiring_manager');
    const rec = await addMember(db, emp.companyId, 'recruiter');
    const insert = `insert into public.jobs (company_id, title, created_by) values ($1, 'Warehouse helper', $2) returning id`;
    await as(db, claims.user(hm), async (tx) => {
      await expect(tx.query(insert, [emp.companyId, hm])).rejects.toThrow(/row-level security/);
    });
    const recJob = await as(
      db,
      claims.user(rec),
      async (tx) => (await rows<{ id: string }>(tx, insert, [emp.companyId, rec]))[0]!.id,
      { commit: true },
    );
    const ownerDraft = await makeJob(db, emp);
    // The recruiter edits their own draft but not the owner's.
    await as(db, claims.user(rec), async (tx) => {
      const own = await tx.query(`update public.jobs set title = 'Warehouse picker' where id = $1`, [recJob]);
      expect(own.affectedRows).toBe(1);
      const other = await tx.query(`update public.jobs set title = 'Changed' where id = $1`, [ownerDraft]);
      expect(other.affectedRows).toBe(0);
    });
  });

  it('billing is visible only with billing.view, also while suspended', async () => {
    const emp = await makeEmployer(db);
    const rec = await addMember(db, emp.companyId, 'recruiter');
    const hr = await addMember(db, emp.companyId, 'hr_admin');
    await db.query(
      `insert into public.orders (company_id, created_by, subtotal_paise, tax_paise, total_paise, tax_mode, tax_rate_bps, idempotency_key)
       values ($1, $2, 39900, 7182, 47082, 'exclusive', 1800, gen_random_uuid())`,
      [emp.companyId, emp.userId],
    );
    const count = async (u: string) =>
      (await read(u, `select id from public.orders where company_id = $1`, [emp.companyId])).length;
    expect(await count(emp.userId)).toBe(1);
    expect(await count(hr)).toBe(1);
    expect(await count(rec)).toBe(0);
    await db.query(`update public.companies set account_status = 'suspended' where id = $1`, [emp.companyId]);
    expect(await count(emp.userId)).toBe(1);
  });
});
