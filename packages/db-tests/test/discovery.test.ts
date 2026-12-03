// Employee S4/S5: search, job detail, saved jobs and job reports (EMP-009/010/011/018/019), and the
// dev-only sample job seed (D-69). All accounts and jobs are synthetic.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, repoRoot, rows } from '../src/harness';
import {
  categoryId,
  claims,
  localityId,
  makeCandidate,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

type Item = { id: string; title: string; is_featured: boolean; salary_min: number | null };
type Result = { total: number; items: Item[] };

let db: PGlite;
let employer: { userId: string; companyId: string };
let cand: string;
const jobs = {} as Record<
  'warehouse' | 'cashier' | 'daily' | 'hidden' | 'featured' | 'paused' | 'draft',
  string
>;

const search = (filters: object = {}, sort = 'relevant', limit = 20, offset = 0, who = cand) =>
  as(
    db,
    claims.user(who),
    async (tx) =>
      (
        await rows<{ r: Result }>(tx, `select public.search_jobs($1, $2, $3, $4) r`, [
          JSON.stringify(filters),
          sort,
          limit,
          offset,
        ])
      )[0]!.r,
  );

const call = <T>(who: string, sql: string, params: unknown[] = []) =>
  as(db, claims.user(who), async (tx) => (await rows<{ r: T }>(tx, sql, params))[0]!.r, {
    commit: true,
  });

beforeAll(async () => {
  db = await bootDatabase();
  employer = await makeEmployer(db);
  cand = await makeCompleteCandidate(db);
  const gajuwaka = await localityId(db, 'Gajuwaka');
  const mvp = await localityId(db, 'MVP Colony');
  const cashier = await categoryId(db, 'cashier');
  const picker = await categoryId(db, 'picker-packer');
  const set = async (id: string, sql: string, params: unknown[] = []) =>
    db.query(`update public.jobs set ${sql} where id = $1`, [id, ...params]);

  jobs.warehouse = await makeJob(db, employer, { activate: true, title: 'Warehouse helper' });
  await set(
    jobs.warehouse,
    `locality_id = $2, category_id = $3, sector_id = (select sector_id from public.job_categories where id = $3),
    salary_min = 12000, salary_max = 14000, shift_codes = '{night}', published_at = now() - interval '5 days'`,
    [gajuwaka, picker],
  );

  jobs.cashier = await makeJob(db, employer, { activate: true, title: 'Cashier' });
  await set(
    jobs.cashier,
    `locality_id = $2, category_id = $3, sector_id = (select sector_id from public.job_categories where id = $3),
    salary_min = 16000, salary_max = 18000, experience_code = 'lt_1_year', published_at = now() - interval '1 day',
    description = 'Billing counter and cash handling'`,
    [mvp, cashier],
  );

  // Daily pay: 700 × 26 = 18,200 a month.
  jobs.daily = await makeJob(db, employer, { activate: true, title: 'Loader' });
  await set(
    jobs.daily,
    `salary_min = 600, salary_max = 700, salary_period = 'day', employment_type_code = 'temporary',
    published_at = now() - interval '2 days'`,
  );

  jobs.hidden = await makeJob(db, employer, { activate: true, title: 'Packer (pay on interview)' });
  await set(
    jobs.hidden,
    `salary_disclosed = false, salary_not_disclosed_ack = true, published_at = now() - interval '3 days'`,
  );

  jobs.featured = await makeJob(db, employer, { activate: true, title: 'Store helper' });
  await set(
    jobs.featured,
    `featured_until = now() + interval '3 days', published_at = now() - interval '10 days'`,
  );

  jobs.paused = await makeJob(db, employer, { activate: true, title: 'Paused helper' });
  await db.query(`select set_config('samarth.actor_kind', 'employer', false)`);
  await set(jobs.paused, `status = 'paused'`);
  await db.query(`select set_config('samarth.actor_kind', '', false)`);

  jobs.draft = await makeJob(db, employer, { title: 'Draft helper' });
});
afterAll(async () => {
  await db?.close();
});

describe('search_jobs', () => {
  it('lists only live jobs, featured first, then newest', async () => {
    const r = await search();
    const ids = r.items.map((i) => i.id);
    expect(ids).not.toContain(jobs.paused);
    expect(ids).not.toContain(jobs.draft);
    expect(ids[0]).toBe(jobs.featured);
    expect(ids.slice(1)).toEqual([jobs.cashier, jobs.daily, jobs.hidden, jobs.warehouse]);
    expect(r.total).toBe(5);
  });

  it('matches word prefixes in the title, description and company name', async () => {
    expect((await search({ q: 'ware help' })).items.map((i) => i.id)).toEqual([jobs.warehouse]);
    expect((await search({ q: 'billing' })).items.map((i) => i.id)).toEqual([jobs.cashier]);
    expect((await search({ q: '50%_' })).total).toBe(0);
  });

  it('combines filters', async () => {
    const mvp = await localityId(db, 'MVP Colony');
    expect((await search({ locality_ids: [mvp] })).items.map((i) => i.id)).toEqual([jobs.cashier]);
    expect((await search({ shift_codes: ['night'] })).items.map((i) => i.id)).toEqual([
      jobs.warehouse,
    ]);
    expect((await search({ experience_codes: ['lt_1_year'] })).items.map((i) => i.id)).toEqual([
      jobs.cashier,
    ]);
    expect((await search({ employment_types: ['temporary'] })).items.map((i) => i.id)).toEqual([
      jobs.daily,
    ]);
    expect((await search({ posted_within_days: 4 })).items.map((i) => i.id).sort()).toEqual(
      [jobs.cashier, jobs.daily, jobs.hidden].sort(),
    );
  });

  it('minimum pay compares monthly equivalents and skips jobs that hide pay', async () => {
    const ids = (await search({ salary_min: 17000 }, 'salary')).items.map((i) => i.id);
    expect(ids).toEqual([jobs.daily, jobs.cashier]);
    expect(ids).not.toContain(jobs.hidden);
  });

  it('hides pay of jobs that do not disclose it', async () => {
    const hidden = (await search({ q: 'interview' })).items[0]!;
    expect(hidden.salary_min).toBeNull();
  });

  it('pages with limit/offset and caps the page size', async () => {
    const first = await search({}, 'newest', 2, 0);
    const second = await search({}, 'newest', 2, 2);
    expect(first.items).toHaveLength(2);
    expect(second.items[0]!.id).not.toBe(first.items[1]!.id);
    expect((await search({}, 'newest', 500)).items.length).toBeLessThanOrEqual(30);
    expect((await search({}, 'newest', 0)).items).toEqual([]);
  });

  it('returns nothing to an incomplete profile and refuses anonymous callers', async () => {
    const incomplete = await makeCandidate(db);
    expect(await search({}, 'relevant', 20, 0, incomplete)).toEqual({ total: 0, items: [] });
    await as(db, claims.anon, async (tx) => {
      await fails(tx, `select public.search_jobs('{}')`, [], /permission denied/);
    });
  });
});

describe('get_public_job', () => {
  it('returns the full listing while it is live, without internal fields', async () => {
    const r = await call<{ available: boolean; job: Record<string, unknown>; saved: boolean }>(
      cand,
      `select public.get_public_job($1) r`,
      [jobs.cashier],
    );
    expect(r.available).toBe(true);
    expect(r.job).toMatchObject({ id: jobs.cashier, title: 'Cashier', salary_min: 16000 });
    expect(r.job).not.toHaveProperty('search_doc');
    expect(r.job).not.toHaveProperty('created_by');
  });

  it('says only "unavailable" for paused or draft jobs', async () => {
    for (const id of [jobs.paused, jobs.draft]) {
      const r = await call<object>(cand, `select public.get_public_job($1) r`, [id]);
      expect(r).toEqual({ available: false, saved: false });
    }
  });
});

describe('saved jobs', () => {
  it('saves a live job once, refuses unlisted jobs, and unsaves', async () => {
    const save = (id: string, saved = true) =>
      call<{ ok: boolean; saved?: boolean; error?: string }>(
        cand,
        `select public.set_job_saved($1, $2) r`,
        [id, saved],
      );
    expect(await save(jobs.warehouse)).toEqual({ ok: true, saved: true });
    expect(await save(jobs.warehouse)).toEqual({ ok: true, saved: true });
    expect(await save(jobs.paused)).toEqual({ ok: false, error: 'job_unavailable' });
    expect(await save(jobs.cashier)).toEqual({ ok: true, saved: true });
    expect(await save(jobs.cashier, false)).toEqual({ ok: true, saved: false });
    const detail = await call<{ saved: boolean }>(cand, `select public.get_public_job($1) r`, [
      jobs.warehouse,
    ]);
    expect(detail.saved).toBe(true);
  });

  it('keeps a saved job in the list as unavailable once it stops being listed', async () => {
    const other = await makeCompleteCandidate(db);
    const job = await makeJob(db, employer, { activate: true, title: 'Soon closed' });
    await call(other, `select public.set_job_saved($1, true) r`, [job]);
    await db.query(`select set_config('samarth.actor_kind', 'employer', false)`);
    await db.query(`update public.jobs set status = 'closed' where id = $1`, [job]);
    await db.query(`select set_config('samarth.actor_kind', '', false)`);
    const list = await call<
      { id: string; available: boolean; title: string; salary_min?: number }[]
    >(other, `select public.my_saved_jobs() r`);
    expect(list).toEqual([
      expect.objectContaining({ id: job, available: false, title: 'Soon closed' }),
    ]);
    expect(list[0]).not.toHaveProperty('salary_min');
  });

  it('clients cannot insert saved rows directly, and see only their own', async () => {
    const other = await makeCompleteCandidate(db);
    await as(db, claims.user(other), async (tx) => {
      await fails(
        tx,
        `insert into public.saved_jobs (candidate_id, job_id) values (auth.uid(), $1)`,
        [jobs.cashier],
        /permission denied/,
      );
      expect(
        await rows(tx, `select * from public.saved_jobs where candidate_id = $1`, [cand]),
      ).toEqual([]);
    });
  });

  it('an incomplete profile cannot save', async () => {
    const incomplete = await makeCandidate(db);
    expect(
      await call(incomplete, `select public.set_job_saved($1, true) r`, [jobs.cashier]),
    ).toEqual({ ok: false, error: 'profile_incomplete' });
  });
});

describe('report_job', () => {
  const report = (who: string, job: string, reason: string, text: string | null = null) =>
    call<{ ok: boolean; existing?: boolean; error?: string; id?: string }>(
      who,
      `select public.report_job($1, $2, $3) r`,
      [job, reason, text],
    );

  it('files one open report per person and job, audited', async () => {
    const who = await makeCompleteCandidate(db);
    const first = await report(who, jobs.cashier, 'asks_for_money', 'Asked for a joining fee');
    expect(first).toMatchObject({ ok: true, existing: false });
    expect(await report(who, jobs.cashier, 'suspicious')).toMatchObject({
      ok: true,
      existing: true,
      id: first.id,
    });
    const own = await as(db, claims.user(who), (tx) =>
      rows(tx, `select reason_code, status from public.reports`),
    );
    expect(own).toEqual([{ reason_code: 'asks_for_money', status: 'open' }]);
    const audit = await db.query(
      `select 1 from audit.audit_log where action = 'report.created' and target_id = $1`,
      [first.id],
    );
    expect(audit.rows).toHaveLength(1);
  });

  it('validates the reason, "other" needs a description, and unknown jobs are refused', async () => {
    const who = await makeCompleteCandidate(db);
    expect(await report(who, jobs.cashier, 'nonsense')).toEqual({
      ok: false,
      error: 'invalid_reason',
    });
    expect(await report(who, jobs.cashier, 'other', 'bad')).toEqual({
      ok: false,
      error: 'description_required',
    });
    expect(await report(who, jobs.draft, 'suspicious')).toEqual({
      ok: false,
      error: 'job_not_found',
    });
  });

  it('is rate limited per person', async () => {
    const who = await makeCompleteCandidate(db);
    const results = [];
    for (let i = 0; i < 11; i++) {
      const job = await makeJob(db, employer, { activate: true, title: `Rate ${i}` });
      results.push(await report(who, job, 'duplicate'));
    }
    expect(results.slice(0, 10).every((r) => r.ok)).toBe(true);
    expect(results[10]).toEqual({ ok: false, error: 'rate_limited' });
  });
});

describe('dev sample jobs (D-69)', () => {
  it('loads on top of seed.sql, is clearly labelled, re-runs cleanly and is browsable', async () => {
    const fresh = await bootDatabase();
    try {
      const sql = readFileSync(join(repoRoot, 'supabase/seed.dev-jobs.sql'), 'utf8');
      await fresh.exec(sql);
      await fresh.exec(sql); // idempotent
      const companies = await fresh.query<{ name: string }>(
        `select name from public.companies where name like '[Sample]%'`,
      );
      expect(companies.rows).toHaveLength(8);
      const live = await fresh.query<{ n: number }>(
        `select count(*)::int n from public.jobs where status = 'active' and expires_at > now()
           and description like 'Sample listing%'`,
      );
      expect(live.rows[0]!.n).toBe(24);
      const viewer = await makeCompleteCandidate(fresh);
      const r = await as(
        fresh,
        claims.user(viewer),
        async (tx) =>
          (await rows<{ r: Result }>(tx, `select public.search_jobs('{}', 'relevant', 5, 0) r`))[0]!
            .r,
      );
      expect(r.total).toBe(24);
      expect(r.items[0]!.is_featured).toBe(true);
    } finally {
      await fresh.close();
    }
  });
});
