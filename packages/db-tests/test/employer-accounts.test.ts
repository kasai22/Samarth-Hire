// Enterprise Phase E1: employer registration data, company profile RPC, verification submission,
// company permission checks and audit correlation (D-76, D-77, D-79, D-91).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, createAuthUser, rows } from '../src/harness';
import {
  addMember,
  claims,
  companyPayload,
  localityId,
  makeAdmin,
  makeEmployer,
} from '../src/fixtures';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, unknown>;
const rpc = async (userId: string, sql: string, params: unknown[] = []) =>
  as(db, claims.user(userId), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, {
    commit: true,
  });

async function register(meta: Json): Promise<string> {
  return createAuthUser(db, { email: `reg${Math.random().toString(36).slice(2)}@example.test`, userMeta: meta });
}

describe('registration (D-77)', () => {
  it('stores contact name, unverified mobile and both consents from sign-up metadata', async () => {
    const id = await register({ full_name: 'Lakshmi R', mobile: '+919999900001', terms_version: 'v1' });
    const ep = await db.query<Json>(`select * from public.employer_profiles where user_id = $1`, [id]);
    expect(ep.rows[0]).toMatchObject({ full_name: 'Lakshmi R', mobile_e164: '+919999900001', mobile_verified_at: null });
    const c = await db.query<{ purpose: string }>(
      `select purpose::text from public.consents where user_id = $1 order by purpose`,
      [id],
    );
    expect(c.rows.map((r) => r.purpose)).toEqual(['privacy_notice', 'employer_terms'].sort());
    const role = await db.query<{ role: string }>(`select role::text from public.profiles where user_id = $1`, [id]);
    expect(role.rows[0]!.role).toBe('employer');
  });

  it('ignores a malformed mobile and never grants anything from metadata', async () => {
    const id = await register({ full_name: 'X', mobile: '12345', role: 'admin', admin_role: 'super_admin' });
    const ep = await db.query<Json>(`select mobile_e164 from public.employer_profiles where user_id = $1`, [id]);
    expect(ep.rows[0]!.mobile_e164).toBeNull();
    expect((await db.query(`select 1 from public.admin_users where user_id = $1`, [id])).rows).toHaveLength(0);
  });

  it('marks the mobile verified only when Supabase Auth confirms the phone change', async () => {
    const id = await register({ full_name: 'Ravi', mobile: '+919999900002', terms_version: 'v1' });
    await db.query(`update auth.users set phone = '919999900002' where id = $1`, [id]);
    const ep = await db.query<Json>(`select mobile_e164, mobile_verified_at from public.employer_profiles where user_id = $1`, [id]);
    expect(ep.rows[0]!.mobile_e164).toBe('+919999900002');
    expect(ep.rows[0]!.mobile_verified_at).not.toBeNull();
    // Clients cannot write the profile directly.
    await as(db, claims.user(id), async (tx) => {
      await expect(
        tx.query(`update public.employer_profiles set mobile_verified_at = now() where user_id = $1`, [id]),
      ).rejects.toThrow(/permission denied/);
    });
  });
});

describe('company profile (save_company_profile)', () => {
  it('creates the company with the caller as owner, then updates it', async () => {
    const id = await register({ full_name: 'Owner One', terms_version: 'v1' });
    const payload = await companyPayload(db);
    const created = await rpc(id, `select public.save_company_profile($1::jsonb) r`, [JSON.stringify(payload)]);
    expect(created).toMatchObject({ ok: true, created: true });
    const companyId = created.company_id as string;
    const m = await db.query<Json>(`select member_role, status from public.company_members where user_id = $1`, [id]);
    expect(m.rows[0]).toEqual({ member_role: 'owner', status: 'active' });

    const updated = await rpc(id, `select public.save_company_profile($1::jsonb) r`, [
      JSON.stringify({ ...payload, name: 'Coastal Logistics Vizag' }),
    ]);
    expect(updated).toMatchObject({ ok: true, created: false, company_id: companyId });
    const audit = await db.query<Json>(
      `select action, actor_role from audit.audit_log where target_id = $1 order by id`,
      [companyId],
    );
    expect(audit.rows.map((r) => r.action)).toEqual(['company.created', 'update']);
    expect(audit.rows[1]!.actor_role).toBe('owner');

    const me = await rpc(id, `select public.employer_me() r`);
    expect(me).toMatchObject({ role: 'owner', member_status: 'active', mobile_verified: false });
    expect((me.company as Json).name).toBe('Coastal Logistics Vizag');
    expect(me.permissions).toContain('billing.purchase');
  });

  it('returns field-level errors and refuses locations outside the launch area', async () => {
    const id = await register({ full_name: 'Owner Two' });
    const outside = await db.query<{ id: string }>(
      `insert into public.localities (city_id, name_en, pincode, is_active)
       values ((select id from public.cities where not is_launch_city limit 1), 'Outside test', '500001', true) returning id`,
    ).catch(() => ({ rows: [] as { id: string }[] }));
    const bad = await rpc(id, `select public.save_company_profile($1::jsonb) r`, [
      JSON.stringify(
        await companyPayload(db, {
          name: ' ',
          website: 'not-a-url',
          pincode: '012345',
          contact_phone: '12345',
          gstin: 'BAD',
          locality_id: outside.rows[0]?.id ?? '00000000-0000-0000-0000-000000000000',
        }),
      ),
    ]);
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.fields as Json).sort()).toEqual(
      ['contact_phone', 'gstin', 'locality_id', 'name', 'pincode', 'website'].sort(),
    );
    expect((await db.query(`select 1 from public.company_members where user_id = $1`, [id])).rows).toHaveLength(0);
  });

  it('only members with company.manage may edit; others get forbidden', async () => {
    const owner = await makeEmployer(db);
    const recruiter = await addMember(db, owner.companyId, 'recruiter');
    const r = await rpc(recruiter, `select public.save_company_profile($1::jsonb) r`, [
      JSON.stringify(await companyPayload(db, { name: 'Taken over' })),
    ]);
    expect(r).toEqual({ ok: false, error: 'forbidden' });
  });

  it('a logo must live in the company folder', async () => {
    const owner = await makeEmployer(db);
    const r = await rpc(owner.userId, `select public.save_company_profile($1::jsonb) r`, [
      JSON.stringify(await companyPayload(db, { logo_path: 'someone-else/logo.png' })),
    ]);
    expect(r).toMatchObject({ ok: false, fields: { logo_path: 'invalid' } });
    const ok = await rpc(owner.userId, `select public.save_company_profile($1::jsonb) r`, [
      JSON.stringify(await companyPayload(db, { logo_path: `${owner.companyId}/logo.png` })),
    ]);
    expect(ok.ok).toBe(true);
  });
});

describe('verification submission (D-79)', () => {
  it('needs a verified mobile, moves to Submitted once, records history and alerts admins', async () => {
    const admin = await makeAdmin(db, 'operations');
    const owner = await makeEmployer(db);
    expect(await rpc(owner.userId, `select public.submit_company_verification('Please verify') r`)).toEqual({
      ok: false,
      error: 'mobile_not_verified',
    });
    await db.query(`update auth.users set phone = '919999900003' where id = $1`, [owner.userId]);
    expect(await rpc(owner.userId, `select public.submit_company_verification('Please verify') r`)).toEqual({ ok: true });
    expect(await rpc(owner.userId, `select public.submit_company_verification(null) r`)).toEqual({
      ok: false,
      error: 'invalid_state',
    });
    const c = await db.query<Json>(`select verification_state::text s, verification_submitted_at from public.companies where id = $1`, [owner.companyId]);
    expect(c.rows[0]!.s).toBe('pending');
    const h = await rpc(owner.userId, `select public.company_verification_history() r`);
    expect(h).toMatchObject([{ from: 'unverified', to: 'pending', note: 'Please verify', actor_kind: 'employer' }]);
    const n = await db.query(`select 1 from public.notifications where user_id = $1 and type = 'admin_verification_requested'`, [admin]);
    expect(n.rows).toHaveLength(1);
    // A badge is never shown for Submitted.
    const badge = await db.query<{ v: boolean }>(
      `select (verification_state = 'verified') v from public.companies where id = $1`,
      [owner.companyId],
    );
    expect(badge.rows[0]!.v).toBe(false);
  });
});

describe('company permission checks (D-76)', () => {
  it('follow role, membership status and company suspension', async () => {
    const owner = await makeEmployer(db);
    const hm = await addMember(db, owner.companyId, 'hiring_manager');
    const gone = await addMember(db, owner.companyId, 'hr_admin', { status: 'deactivated' });
    const check = (user: string, perm: string, allowSuspended = false) =>
      as(db, claims.user(user), async (tx) =>
        (await rows<{ v: boolean }>(tx, `select app.has_company_permission($1, $2, $3) v`, [owner.companyId, perm, allowSuspended]))[0]!.v,
      );
    expect(await check(owner.userId, 'team.manage')).toBe(true);
    expect(await check(hm, 'applications.view_assigned')).toBe(true);
    expect(await check(hm, 'billing.view')).toBe(false);
    expect(await check(gone, 'company.view')).toBe(false);
    await as(db, claims.user(gone), async (tx) => {
      expect(await rows(tx, `select * from public.companies`)).toEqual([]);
    });

    await db.query(`update public.companies set account_status = 'suspended' where id = $1`, [owner.companyId]);
    expect(await check(owner.userId, 'jobs.create')).toBe(false);
    expect(await check(owner.userId, 'billing.view', true)).toBe(true);
    const me = await rpc(owner.userId, `select public.employer_me() r`);
    expect(me.company_suspended).toBe(true);
  });

  it('employers in other companies get nothing', async () => {
    const a = await makeEmployer(db);
    const b = await makeEmployer(db);
    const v = await as(db, claims.user(b.userId), async (tx) =>
      (await rows<{ v: boolean }>(tx, `select app.has_company_permission($1, 'company.view') v`, [a.companyId]))[0]!.v,
    );
    expect(v).toBe(false);
  });
});

describe('audit correlation (D-91)', () => {
  it('stores the x-request-id header sent through PostgREST', async () => {
    const owner = await makeEmployer(db);
    const payload = JSON.stringify(await companyPayload(db, { name: 'Correlated Co', locality_id: await localityId(db) }));
    await as(
      db,
      claims.user(owner.userId),
      async (tx) => {
        await tx.query(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-request-id': 'req-e1-test' })]);
        await tx.query(`select public.save_company_profile($1::jsonb)`, [payload]);
      },
      { commit: true },
    );
    const a = await db.query<Json>(
      `select request_id from audit.audit_log where target_id = $1 order by id desc limit 1`,
      [owner.companyId],
    );
    expect(a.rows[0]!.request_id).toBe('req-e1-test');
  });
});
