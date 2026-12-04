// Role assignment, admin elevation and permission checks (ARCHITECTURE §4, §5.5).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, createAuthUser, fails, rejects } from '../src/harness';
import { claims, makeAdmin, makeCandidate } from '../src/fixtures';
import { PERMISSIONS } from '@samarth/shared';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

const roleOf = async (id: string) =>
  (
    await db.query<{ role: string }>(`select role::text from public.profiles where user_id = $1`, [
      id,
    ])
  ).rows[0]?.role;

describe('role assignment on sign-up', () => {
  it('phone-only sign-up becomes a candidate with a candidate profile', async () => {
    const id = await makeCandidate(db);
    expect(await roleOf(id)).toBe('candidate');
    const r = await db.query<{ m: string }>(
      `select mobile_e164 m from public.candidate_profiles where user_id = $1`,
      [id],
    );
    expect(r.rows[0]!.m).toMatch(/^\+9199999\d{5}$/);
  });

  it('email sign-up becomes an employer', async () => {
    const id = await createAuthUser(db, { email: 'new.employer@example.test' });
    expect(await roleOf(id)).toBe('employer');
  });

  it('client-controlled user_metadata can never grant admin', async () => {
    const id = await createAuthUser(db, {
      email: 'sneaky@example.test',
      userMeta: { role: 'admin', admin_role: 'super_admin' },
    });
    expect(await roleOf(id)).toBe('employer');
    const r = await db.query(`select 1 from public.admin_users where user_id = $1`, [id]);
    expect(r.rows).toHaveLength(0);
  });

  it('server-set app_metadata creates the single Admin role; a requested admin_role is ignored (D-109)', async () => {
    const id = await createAuthUser(db, {
      email: 'legacy-role@example.test',
      appMeta: { role: 'admin', admin_role: 'finance' },
    });
    expect(await roleOf(id)).toBe('admin');
    const r = await db.query<{ r: string }>(
      `select admin_role::text r from public.admin_users where user_id = $1`,
      [id],
    );
    expect(r.rows[0]!.r).toBe('admin');
  });

  it('retired multi-admin roles can no longer be stored (D-109)', async () => {
    const id = await makeAdmin(db);
    for (const role of ['super_admin', 'operations', 'finance', 'support', 'analyst']) {
      await rejects(
        db.query(
          `update public.admin_users set admin_role = $2::public.admin_role where user_id = $1`,
          [id, role],
        ),
        /admin_users_single_role/,
      );
      await rejects(
        db.query(
          `insert into public.admin_role_permissions (admin_role, permission) values ($1::public.admin_role, 'jobs.read')`,
          [role],
        ),
        /admin_role_permissions_single_role/,
      );
    }
  });

  it('admins require an email address', async () => {
    await rejects(
      createAuthUser(db, { phone: '919999988888', appMeta: { role: 'admin' } }),
      /require an email/,
    );
  });

  it('a profile role is immutable', async () => {
    const id = await makeCandidate(db);
    await rejects(
      db.query(`update public.profiles set role = 'admin' where user_id = $1`, [id]),
      /role/i,
    );
  });

  it('a user cannot change their own role or status through the API', async () => {
    const id = await makeCandidate(db);
    await as(db, claims.user(id), async (tx) => {
      await fails(
        tx,
        `update public.profiles set role = 'employer' where user_id = $1`,
        [id],
        /permission denied/,
      );
      await fails(
        tx,
        `update public.profiles set account_status = 'active' where user_id = $1`,
        [id],
        /permission denied/,
      );
      // The one column they may change:
      const r = await tx.query(
        `update public.profiles set preferred_language = 'te' where user_id = $1`,
        [id],
      );
      expect(r.affectedRows).toBe(1);
    });
  });

  it('a verified phone change keeps the candidate mobile in sync, but clients cannot edit it', async () => {
    const id = await makeCandidate(db);
    await as(db, claims.user(id), async (tx) => {
      await rejects(
        tx.query(
          `update public.candidate_profiles set mobile_e164 = '+919999977777' where user_id = $1`,
          [id],
        ),
        /permission denied/,
      );
    });
    await db.query(`update auth.users set phone = '919999966666' where id = $1`, [id]);
    const r = await db.query<{ m: string }>(
      `select mobile_e164 m from public.candidate_profiles where user_id = $1`,
      [id],
    );
    expect(r.rows[0]!.m).toBe('+919999966666');
  });
});

describe('access token hook', () => {
  it('adds role claims from the database, not from client metadata', async () => {
    const id = await makeAdmin(db);
    const r = await db.query<{ c: Record<string, unknown> }>(
      `select public.custom_access_token_hook(jsonb_build_object('user_id', $1::text, 'claims', '{"sub":"x","user_role":"candidate"}'::jsonb)) -> 'claims' c`,
      [id],
    );
    expect(r.rows[0]!.c).toMatchObject({
      user_role: 'admin',
      admin_role: 'admin',
      account_status: 'active',
    });
  });

  it('cannot be executed by client roles', async () => {
    const id = await makeCandidate(db);
    await as(db, claims.user(id), (tx) =>
      rejects(tx.query(`select public.custom_access_token_hook('{}'::jsonb)`), /permission denied/),
    );
  });
});

describe('development send-SMS hook', () => {
  it('refuses every send with an error Supabase Auth reports to the caller', async () => {
    const r = await db.query<{ e: { http_code: number; message: string } }>(
      `select public.sms_disabled_hook('{"user":{"phone":"919999900099"},"sms":{"otp":"123456"}}'::jsonb) -> 'error' e`,
    );
    expect(r.rows[0]!.e.http_code).toBe(503);
    expect(r.rows[0]!.e.message).toMatch(/disabled/);
  });

  it('cannot be executed by client roles', async () => {
    const id = await makeCandidate(db);
    await as(db, claims.user(id), (tx) =>
      rejects(tx.query(`select public.sms_disabled_hook('{}'::jsonb)`), /permission denied/),
    );
  });
});

describe('admin permissions', () => {
  const has = (sub: string, aal: 'aal1' | 'aal2', perm: string) =>
    as(db, claims.user(sub, aal), async (tx) => {
      const r = await tx.query<{ ok: boolean }>(`select app.has_permission($1) ok`, [perm]);
      return r.rows[0]!.ok;
    });

  it('require MFA (aal2)', async () => {
    const id = await makeAdmin(db);
    expect(await has(id, 'aal1', 'jobs.moderate')).toBe(false);
    expect(await has(id, 'aal2', 'jobs.moderate')).toBe(true);
  });

  it('give the single Admin every platform permission and no admin management (D-109)', async () => {
    const id = await makeAdmin(db);
    for (const perm of PERMISSIONS) expect(await has(id, 'aal2', perm), perm).toBe(true);
    expect(await has(id, 'aal2', 'admins.manage')).toBe(false);
    expect(await has(id, 'aal2', 'no.such.permission')).toBe(false);
  });

  it('are lost when the admin is deactivated or suspended', async () => {
    const id = await makeAdmin(db);
    await db.query(`update public.admin_users set is_active = false where user_id = $1`, [id]);
    expect(await has(id, 'aal2', 'dashboard.view')).toBe(false);
    const id2 = await makeAdmin(db);
    await db.query(`update public.profiles set account_status = 'suspended' where user_id = $1`, [
      id2,
    ]);
    expect(await has(id2, 'aal2', 'dashboard.view')).toBe(false);
  });

  it('are never granted to non-admins', async () => {
    const id = await makeCandidate(db);
    expect(await has(id, 'aal2', 'dashboard.view')).toBe(false);
  });
});
