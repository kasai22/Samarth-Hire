// Enterprise Phase E4: job drafts, server-side publish validation, live edits (D-16 locks, versions,
// deadline extend-only), lifecycle actions, duplicate/delete and employer job reads (brief §6).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, rejects, rows } from '../src/harness';
import {
  addMember,
  claims,
  localityId,
  makeApplication,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
  sectorId,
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
  as(db, claims.user(userId), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, { commit: true });

const todayIst = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

async function fullPayload(over: Json = {}): Promise<Json> {
  const sector = await sectorId(db);
  const cat = await db.query<{ id: string }>(
    `select id from public.job_categories where sector_id = $1 and is_active order by sort_order limit 1`,
    [sector],
  );
  return {
    title: 'Warehouse picker',
    sector_id: sector,
    category_id: cat.rows[0]!.id,
    description: 'Pick and pack orders in our Gajuwaka warehouse. Training provided on day one.',
    responsibilities: 'Picking, packing, loading.',
    qualifications: 'Able to lift 15 kg.',
    vacancies: 3,
    employment_type_code: 'full_time',
    salary_disclosed: true,
    salary_min: 12000,
    salary_max: 15000,
    salary_period: 'month',
    locality_id: await localityId(db),
    education_min_code: 'class_10',
    experience_code: (await db.query<{ code: string }>(
      `select code from public.taxonomy_options where kind = 'experience_band' and is_active order by sort_order limit 1`,
    )).rows[0]!.code,
    shift_codes: ['day'],
    benefit_codes: [],
    skill_codes: [],
    application_deadline: inDays(20),
    contact_name: 'Ravi',
    contact_phone: '+919999900011',
    contact_email: 'HR@Coastal.example.test',
    no_candidate_fees_confirmed: true,
    ...over,
  };
}

describe('drafts', () => {
  it('saves partial drafts, rejects malformed fields and reports what blocks publishing', async () => {
    const emp = await makeEmployer(db);
    const created = await rpc(emp.userId, `select public.save_job(null, $1) as r`, [{ title: 'Cook' }]);
    expect(created).toMatchObject({ ok: true, created: true });
    const id = created.job_id as string;

    const bad = await rpc(emp.userId, `select public.save_job($1, $2) as r`, [
      id,
      { title: 'Co', vacancies: 0, sector_id: 'nope', shift_codes: ['moon'], contact_phone: '12345', application_deadline: '2026-02-30' },
    ]);
    expect(bad).toMatchObject({
      ok: false,
      error: 'validation',
      fields: {
        title: 'too_short',
        vacancies: 'range',
        sector_id: 'invalid',
        shift_codes: 'invalid',
        contact_phone: 'invalid',
        application_deadline: 'invalid',
      },
    });

    const detail = await rpc(emp.userId, `select public.employer_job($1) as r`, [id]);
    const blocking = detail.publish_errors as Json;
    expect(blocking).toMatchObject({
      description: 'required',
      sector_id: 'required',
      locality_id: 'required',
      application_deadline: 'required',
      no_candidate_fees_confirmed: 'confirm',
    });
    expect((detail.can as Json).manage).toBe(true);
  });

  it('a complete draft has no publish errors; contact details are stored but never public', async () => {
    const emp = await makeEmployer(db);
    const r = await rpc(emp.userId, `select public.save_job(null, $1) as r`, [await fullPayload()]);
    const detail = await rpc(emp.userId, `select public.employer_job($1) as r`, [r.job_id]);
    expect(detail.publish_errors).toEqual({});
    expect((detail.job as Json).contact_email).toBe('hr@coastal.example.test');
    const cols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'public' and table_name = 'public_jobs'`,
    );
    expect(cols.rows.map((c) => c.column_name)).not.toEqual(
      expect.arrayContaining(['contact_phone']),
    );
    for (const c of ['contact_name', 'contact_phone', 'contact_email']) {
      expect(cols.rows.map((x) => x.column_name)).not.toContain(c);
    }
  });

  it('checks salary rules (D-21), sector/category match, launch area and prohibited content', async () => {
    const emp = await makeEmployer(db);
    const draft = (await rpc(emp.userId, `select public.save_job(null, $1) as r`, [{ title: 'Helper' }])).job_id;
    const otherSectorCat = await db.query<{ id: string }>(
      `select c.id from public.job_categories c where c.sector_id <> $1 and c.is_active limit 1`,
      [await sectorId(db)],
    );
    const res = await rpc(emp.userId, `select public.save_job($1, $2) as r`, [
      draft,
      {
        ...(await fullPayload()),
        category_id: otherSectorCat.rows[0]!.id,
        salary_min: 20000,
        salary_max: 10000,
        description: 'Pay a registration fee of Rs 500 before joining. Great opportunity for freshers.',
      },
    ]);
    expect(res).toMatchObject({
      ok: false,
      fields: { category_id: 'category_sector', salary_max: 'salary_range', description: 'prohibited' },
    });
    // Not disclosed requires the acknowledgement on the publish check.
    await rpc(emp.userId, `select public.save_job($1, $2) as r`, [
      draft,
      { ...(await fullPayload()), salary_disclosed: false },
    ]);
    const detail = await rpc(emp.userId, `select public.employer_job($1) as r`, [draft]);
    expect(detail.publish_errors).toMatchObject({ salary_not_disclosed_ack: 'salary_required' });
    expect((detail.job as Json).salary_min).toBeNull();
  });

  it('duplicates into a fresh draft and deletes drafts without orders only', async () => {
    const emp = await makeEmployer(db);
    const live = await makeJob(db, emp, { activate: true });
    const dup = await rpc(emp.userId, `select public.duplicate_job($1) as r`, [live]);
    expect(dup.ok).toBe(true);
    const row = await db.query<Json>(`select status::text, application_deadline, created_by from public.jobs where id = $1`, [
      dup.job_id,
    ]);
    expect(row.rows[0]).toMatchObject({ status: 'draft', application_deadline: null, created_by: emp.userId });
    expect(await rpc(emp.userId, `select public.delete_job_draft($1) as r`, [live])).toMatchObject({ error: 'invalid_state' });
    expect(await rpc(emp.userId, `select public.delete_job_draft($1) as r`, [dup.job_id])).toMatchObject({ ok: true });
    expect((await db.query(`select 1 from public.jobs where id = $1`, [dup.job_id])).rows).toHaveLength(0);
  });
});

describe('live jobs', () => {
  async function liveJob() {
    const emp = await makeEmployer(db);
    const id = (await rpc(emp.userId, `select public.save_job(null, $1) as r`, [await fullPayload()])).job_id as string;
    await db.query(`update public.jobs set status = 'payment_pending' where id = $1`, [id]);
    await db.query(
      `update public.jobs set status = 'active', published_at = now(), validity_ends_at = now() + interval '30 days',
         expires_at = least(now() + interval '30 days', app.deadline_end(application_deadline)) where id = $1`,
      [id],
    );
    return { emp, id };
  }

  it('edits a live job with full validation, versioning and audit', async () => {
    const { emp, id } = await liveJob();
    expect(
      await rpc(emp.userId, `select public.save_job($1, $2) as r`, [id, { ...(await fullPayload()), description: '' }]),
    ).toMatchObject({ ok: false, fields: { description: 'required' } });
    expect(
      await rpc(emp.userId, `select public.save_job($1, $2) as r`, [id, await fullPayload({ vacancies: 5 })]),
    ).toMatchObject({ ok: true });
    const v = await db.query<{ version: number }>(`select version from public.job_versions where job_id = $1`, [id]);
    expect(v.rows.map((r) => r.version)).toEqual([2]);
    const audit = await db.query(`select 1 from audit.audit_log where action = 'job.edited_live' and target_id = $1`, [id]);
    expect(audit.rows).toHaveLength(1);
  });

  it('locks D-16 fields after the first application and only extends the deadline', async () => {
    const { emp, id } = await liveJob();
    await makeApplication(db, id, await makeCompleteCandidate(db));
    const locked = await rpc(emp.userId, `select public.save_job($1, $2) as r`, [
      id,
      await fullPayload({ title: 'Senior picker', salary_min: 13000, shift_codes: ['night'], application_deadline: inDays(10) }),
    ]);
    expect(locked).toMatchObject({
      ok: false,
      error: 'locked',
      fields: { title: 'locked', salary_min: 'locked', shift_codes: 'locked', application_deadline: 'extend_only' },
    });
    // Description, vacancies and a later deadline are still editable; expiry follows the deadline.
    const ok = await rpc(emp.userId, `select public.save_job($1, $2) as r`, [
      id,
      await fullPayload({ vacancies: 10, application_deadline: inDays(25), description: 'Updated description of the warehouse picker role.' }),
    ]);
    expect(ok).toMatchObject({ ok: true });
    const detail = await rpc(emp.userId, `select public.employer_job($1) as r`, [id]);
    expect(detail.locked_fields).toContain('title');
  });

  it('pauses, resumes and closes through the state machine; expired jobs cannot resume', async () => {
    const { emp, id } = await liveJob();
    expect(await rpc(emp.userId, `select public.job_action($1, 'resume') as r`, [id])).toMatchObject({ error: 'invalid_state' });
    expect(await rpc(emp.userId, `select public.job_action($1, 'pause') as r`, [id])).toMatchObject({ ok: true, status: 'paused' });
    const pub = await db.query(`select 1 from public.public_jobs where id = $1`, [id]);
    expect(pub.rows).toHaveLength(0); // paused jobs are hidden from candidates
    expect(await rpc(emp.userId, `select public.job_action($1, 'resume') as r`, [id])).toMatchObject({ ok: true, status: 'active' });
    expect(await rpc(emp.userId, `select public.job_action($1, 'close', 'hacked') as r`, [id])).toMatchObject({
      error: 'validation',
    });
    expect(await rpc(emp.userId, `select public.job_action($1, 'close', 'filled') as r`, [id])).toMatchObject({
      ok: true,
      status: 'closed',
    });
    const hist = await db.query<{ to_status: string; actor_kind: string }>(
      `select to_status::text, actor_kind::text from public.job_status_history where job_id = $1 order by created_at, to_status`,
      [id],
    );
    expect(hist.rows.filter((h) => h.actor_kind === 'employer').map((h) => h.to_status)).toEqual(
      expect.arrayContaining(['paused', 'active', 'closed']),
    );
    expect(await rpc(emp.userId, `select public.save_job($1, '{}'::jsonb) as r`, [id])).toMatchObject({ error: 'not_editable' });

    const other = await liveJob();
    await rpc(other.emp.userId, `select public.job_action($1, 'pause') as r`, [other.id]);
    await db.query(`update public.jobs set expires_at = now() - interval '1 minute' where id = $1`, [other.id]);
    expect(await rpc(other.emp.userId, `select public.job_action($1, 'resume') as r`, [other.id])).toMatchObject({
      error: 'expired',
    });
  });

  it('hiring managers cannot edit or act on jobs; recruiters only on their own or assigned', async () => {
    const { emp, id } = await liveJob();
    const hm = await addMember(db, emp.companyId, 'hiring_manager');
    const rec = await addMember(db, emp.companyId, 'recruiter');
    expect(await rpc(rec, `select public.job_action($1, 'pause') as r`, [id])).toMatchObject({ error: 'not_found' });
    await rpc(emp.userId, `select public.set_job_assignees($1, $2) as r`, [id, [hm, rec]]);
    await rejects(rpc(hm, `select public.job_action($1, 'pause') as r`, [id]), /forbidden/);
    await rejects(rpc(hm, `select public.save_job($1, '{}'::jsonb) as r`, [id]), /forbidden/);
    expect(await rpc(rec, `select public.job_action($1, 'pause') as r`, [id])).toMatchObject({ ok: true });
    const hmView = await rpc(hm, `select public.employer_job($1) as r`, [id]);
    expect(hmView.can).toMatchObject({ manage: false, view_applicants: true });
  });
});

describe('employer_jobs list', () => {
  it('filters by status and title, counts by status and respects visibility', async () => {
    const emp = await makeEmployer(db);
    const rec = await addMember(db, emp.companyId, 'recruiter');
    await makeJob(db, emp, { title: 'Delivery rider' });
    await makeJob(db, emp, { title: 'Delivery partner', activate: true });
    await makeJob(db, emp, { title: 'Accountant', activate: true });
    const all = await rpc(emp.userId, `select public.employer_jobs($1) as r`, [{}]);
    expect(all.total).toBe(3);
    expect(all.counts).toMatchObject({ draft: 1, active: 2 });
    const filtered = await rpc(emp.userId, `select public.employer_jobs($1) as r`, [{ status: ['active'], q: 'deliv' }]);
    expect((filtered.items as Json[]).map((i) => i.title)).toEqual(['Delivery partner']);
    // Wildcards in the search box are literal.
    expect((await rpc(emp.userId, `select public.employer_jobs($1) as r`, [{ q: '%' }])).total).toBe(0);
    expect((await rpc(rec, `select public.employer_jobs($1) as r`, [{}])).total).toBe(0);
  });
});

describe('clients cannot bypass the RPCs', () => {
  it('direct job writes are refused', async () => {
    const emp = await makeEmployer(db);
    const id = await makeJob(db, emp);
    await as(db, claims.user(emp.userId), async (tx) => {
      await expect(tx.query(`update public.jobs set title = 'x' where id = $1`, [id])).rejects.toThrow(/permission denied/);
    });
    expect(todayIst()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
