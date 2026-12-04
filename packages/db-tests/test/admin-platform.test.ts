// Admin platform: one Admin role with full permissions (D-109), admin_me, MFA-gated access, and no
// client-callable admin user management in the MVP.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, createAuthUser, rejects, rows } from '../src/harness';
import { PERMISSIONS } from '@samarth/shared';
import { claims, makeAdmin, makeCandidate, makeEmployer } from '../src/fixtures';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, unknown>;
const rpc = async (
  userId: string,
  sql: string,
  params: unknown[] = [],
  aal: 'aal1' | 'aal2' = 'aal2',
) =>
  as(db, claims.user(userId, aal), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, {
    commit: true,
  });

describe('admin_me', () => {
  it('reports the single Admin role, every permission and the assurance level, even before MFA', async () => {
    const admin = await makeAdmin(db);
    const before = await rpc(admin, `select public.admin_me() as r`, [], 'aal1');
    expect(before).toMatchObject({ is_admin: true, role: 'admin', is_active: true, aal: 'aal1' });
    expect([...(before.permissions as string[])].sort()).toEqual([...PERMISSIONS].sort());
    expect(before.permissions).not.toContain('admins.manage');
  });

  it('says not-admin for employers and candidates', async () => {
    const emp = await makeEmployer(db);
    expect(await rpc(emp.userId, `select public.admin_me() as r`)).toEqual({ is_admin: false });
    const cand = await makeCandidate(db);
    expect(await rpc(cand, `select public.admin_me() as r`)).toEqual({ is_admin: false });
  });

  it('stores the admin display name from creation metadata', async () => {
    const id = await createAuthUser(db, {
      email: `named.admin@example.test`,
      appMeta: { role: 'admin' },
      userMeta: { full_name: 'Padma K' },
    });
    expect((await rpc(id, `select public.admin_me() as r`)).full_name).toBe('Padma K');
  });
});

describe('single Admin access (D-109)', () => {
  it('reads payments only at aal2, and only while active', async () => {
    const admin = await makeAdmin(db);
    const count = (aal: 'aal1' | 'aal2') =>
      as(
        db,
        claims.user(admin, aal),
        async (tx) =>
          (await rows<{ n: number }>(tx, `select count(*)::int n from public.orders`))[0]!.n,
      );
    expect(await count('aal1')).toBe(0);
    await expect(count('aal2')).resolves.toBeGreaterThanOrEqual(0);
    expect(await rpc(admin, `select app.has_permission('payments.read') as r`)).toBe(true);
    await db.query(`update public.admin_users set is_active = false where user_id = $1`, [admin]);
    expect(await rpc(admin, `select app.has_permission('payments.read') as r`)).toBe(false);
  });

  it('has no client-callable admin user management in the MVP', async () => {
    const admin = await makeAdmin(db);
    for (const sql of [
      `select public.admin_users_list() as r`,
      `select public.admin_authorize_invite('x@example.test', 'admin', 'X') as r`,
      `select public.admin_set_admin_role('${admin}', 'admin', 'reason') as r`,
      `select public.admin_set_admin_active('${admin}', false, 'reason') as r`,
    ]) {
      await rejects(rpc(admin, sql), /permission denied/);
    }
  });

  it('never lets public sign-up create an admin', async () => {
    const id = await createAuthUser(db, {
      email: 'wannabe.admin@example.test',
      userMeta: { role: 'admin', admin_role: 'admin' },
    });
    const r = await db.query(`select 1 from public.admin_users where user_id = $1`, [id]);
    expect(r.rows).toHaveLength(0);
    expect(await rpc(id, `select public.admin_me() as r`)).toEqual({ is_admin: false });
  });
});
