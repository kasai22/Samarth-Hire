// Enterprise Phase A1: admin roles (incl. Support), admin_me, admin user management, MFA-gated access
// and last-super-admin protection (brief §13, D-80, D-90).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, createAuthUser, rejects, rows } from '../src/harness';
import { claims, makeAdmin, makeEmployer } from '../src/fixtures';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, unknown>;
const rpc = async (userId: string, sql: string, params: unknown[] = [], aal: 'aal1' | 'aal2' = 'aal2') =>
  as(db, claims.user(userId, aal), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, {
    commit: true,
  });

describe('admin_me', () => {
  it('reports live role, permissions and assurance level, even before MFA', async () => {
    const support = await makeAdmin(db, 'support');
    const before = await rpc(support, `select public.admin_me() as r`, [], 'aal1');
    expect(before).toMatchObject({ is_admin: true, role: 'support', is_active: true, aal: 'aal1' });
    expect(before.permissions).toEqual(
      expect.arrayContaining(['support.manage', 'refunds.request', 'employers.read']),
    );
    expect(before.permissions).not.toContain('payments.read');
    expect(before.permissions).not.toContain('payments.refund');
    expect(before.permissions).not.toContain('exports.personal_data');
  });

  it('says not-admin for employers and candidates', async () => {
    const emp = await makeEmployer(db);
    expect(await rpc(emp.userId, `select public.admin_me() as r`)).toEqual({ is_admin: false });
  });

  it('stores the admin display name from creation metadata', async () => {
    const id = await createAuthUser(db, {
      email: `named.admin@example.test`,
      appMeta: { role: 'admin', admin_role: 'finance' },
      userMeta: { full_name: 'Padma K' },
    });
    expect((await rpc(id, `select public.admin_me() as r`)).full_name).toBe('Padma K');
  });
});

describe('admin user management (admins.manage)', () => {
  it('lists admins with MFA status, only for super admins with an aal2 session', async () => {
    const sa = await makeAdmin(db, 'super_admin');
    const ops = await makeAdmin(db, 'operations');
    await db.query(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [sa]);
    const list = (await rpc(sa, `select public.admin_users_list() as r`)) as unknown as Json[];
    const me = list.find((a) => a.user_id === sa)!;
    expect(me).toMatchObject({ is_me: true, mfa_enrolled: true, role: 'super_admin' });
    expect(list.find((a) => a.user_id === ops)).toMatchObject({ mfa_enrolled: false, role: 'operations' });

    await rejects(rpc(ops, `select public.admin_users_list() as r`), /forbidden/);
    await rejects(rpc(sa, `select public.admin_users_list() as r`, [], 'aal1'), /forbidden/);
  });

  it('authorises and audits invitations with validation and duplicate checks', async () => {
    const sa = await makeAdmin(db, 'super_admin');
    expect(
      await rpc(sa, `select public.admin_authorize_invite($1, $2, $3) as r`, ['bad', 'analyst', '']),
    ).toMatchObject({ ok: false, error: 'validation', fields: { email: 'invalid', role: 'invalid', full_name: 'required' } });
    const taken = await createAuthUser(db, { email: 'taken@example.test' });
    expect(taken).toBeTruthy();
    expect(
      await rpc(sa, `select public.admin_authorize_invite($1, 'support', 'Ravi') as r`, ['Taken@Example.test']),
    ).toMatchObject({ ok: false, error: 'exists' });
    expect(
      await rpc(sa, `select public.admin_authorize_invite($1, 'support', 'Ravi') as r`, ['new.support@example.test']),
    ).toMatchObject({ ok: true, email: 'new.support@example.test' });
    const audit = await db.query<{ actor_role: string }>(
      `select actor_role from audit.audit_log where action = 'admin.invite_authorized' and target_id = 'new.support@example.test'`,
    );
    expect(audit.rows[0]!.actor_role).toBe('super_admin');
  });

  it('changes roles and deactivates with a reason, never on oneself', async () => {
    const sa = await makeAdmin(db, 'super_admin');
    const fin = await makeAdmin(db, 'finance');
    expect(await rpc(sa, `select public.admin_set_admin_role($1, 'support', '') as r`, [fin])).toMatchObject({
      error: 'validation',
      fields: { reason: 'required' },
    });
    expect(
      await rpc(sa, `select public.admin_set_admin_role($1, 'support', 'Moved to support desk') as r`, [fin]),
    ).toMatchObject({ ok: true });
    expect((await rpc(fin, `select public.admin_me() as r`)).role).toBe('support');
    const audit = await db.query<{ reason: string; before: Json; after: Json }>(
      `select reason, before, after from audit.audit_log where action = 'admin.role_changed' and target_id = $1`,
      [fin],
    );
    expect(audit.rows[0]).toMatchObject({
      reason: 'Moved to support desk',
      before: { role: 'finance' },
      after: { role: 'support' },
    });

    expect(await rpc(sa, `select public.admin_set_admin_role($1, 'operations', 'self change') as r`, [sa])).toMatchObject({
      error: 'self',
    });
    expect(await rpc(sa, `select public.admin_set_admin_active($1, false, 'self') as r`, [sa])).toMatchObject({
      error: 'self',
    });

    expect(await rpc(sa, `select public.admin_set_admin_active($1, false, 'Left the company') as r`, [fin])).toMatchObject({
      ok: true,
    });
    const me = await rpc(fin, `select public.admin_me() as r`);
    expect(me).toMatchObject({ is_active: false, permissions: [] });
    // A deactivated admin loses every permission at once (has_permission checks is_active).
    await rejects(rpc(fin, `select public.admin_users_list() as r`), /forbidden/);
    expect(await rpc(sa, `select public.admin_set_admin_active($1, true, 'Returned') as r`, [fin])).toMatchObject({
      ok: true,
    });
  });

  it('keeps at least one active super admin', async () => {
    const sa = await makeAdmin(db, 'super_admin');
    const peer = await makeAdmin(db, 'super_admin');
    await db.query(`update public.admin_users set is_active = false where admin_role = 'super_admin' and user_id <> all($1)`, [
      [sa, peer],
    ]);
    expect(await rpc(sa, `select public.admin_set_admin_role($1, 'finance', 'Rotation') as r`, [peer])).toMatchObject({
      ok: true,
    });
    // `sa` is now the only active super admin: nobody else holds admins.manage, and it cannot demote itself.
    await rejects(rpc(peer, `select public.admin_set_admin_role($1, 'finance', 'Rotation') as r`, [sa]), /forbidden/);
    expect(await rpc(sa, `select public.admin_set_admin_active($1, false, 'Leaving') as r`, [sa])).toMatchObject({
      error: 'self',
    });
  });
});

describe('support role boundaries', () => {
  it('cannot read payments or manage admins', async () => {
    const support = await makeAdmin(db, 'support');
    const n = await as(db, claims.user(support, 'aal2'), async (tx) =>
      (await rows<{ n: number }>(tx, `select count(*)::int n from public.orders`))[0]!.n,
    );
    expect(n).toBe(0);
    await rejects(rpc(support, `select public.admin_authorize_invite('x@example.test', 'support', 'X') as r`), /forbidden/);
  });
});
