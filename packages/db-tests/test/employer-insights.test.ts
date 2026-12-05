// Release Phase 2: employer dashboard (E3) and analytics (E7). Scope follows the team roles
// (D-95), money needs billing.view, and a figure the caller may not see is null, never 0.
// Job views come from the employee app's job_viewed events. Synthetic data only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, rejects, rows } from '../src/harness';
import { addMember, claims, makeCompleteCandidate, makeEmployer, makeJob } from '../src/fixtures';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: PGlite;
let owner: { userId: string; companyId: string };
let other: { userId: string; companyId: string };
let recruiter: string; // assigned to jobA only
let manager: string; // hiring manager, assigned to jobA, no billing
let jobA: string;
let jobB: string;
let appA1: string;
let candA1: string;

const call = (who: string, sql: string, params: unknown[] = []) =>
  as(db, claims.user(who), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, { commit: true });
const dashboard = (who: string) => call(who, `select public.employer_dashboard() r`);
const analytics = (who: string, days = 90) => call(who, `select public.employer_analytics($1) r`, [days]);
const track = (who: string, event: string, props: Json) =>
  as(db, claims.user(who), async (tx) => {
    await tx.query(`select public.track_event($1, $2::jsonb)`, [event, JSON.stringify(props)]);
  }, { commit: true });

beforeAll(async () => {
  db = await bootDatabase();
  owner = await makeEmployer(db);
  other = await makeEmployer(db);
  recruiter = await addMember(db, owner.companyId, 'recruiter');
  manager = await addMember(db, owner.companyId, 'hiring_manager');
  jobA = await makeJob(db, owner, { activate: true, title: 'Store helper' });
  jobB = await makeJob(db, owner, { activate: true, title: 'Delivery rider' });
  await makeJob(db, owner, { title: 'Draft cook' });
  for (const u of [recruiter, manager]) {
    await db.query(`insert into public.job_assignments (job_id, user_id) values ($1, $2)`, [jobA, u]);
  }
  // jobB closes within a week.
  await db.query(`update public.jobs set expires_at = now() + interval '3 days' where id = $1`, [jobB]);
  const apply = async (who: string, job: string) =>
    (await call(who, `select public.apply_to_job($1, gen_random_uuid()) r`, [job])).application.id as string;
  candA1 = await makeCompleteCandidate(db);
  appA1 = await apply(candA1, jobA);
  await apply(await makeCompleteCandidate(db), jobA);
  await apply(await makeCompleteCandidate(db), jobB);
  await call(owner.userId, `select public.employer_set_application_status($1, 'shortlisted', null) r`, [appA1]);
});
afterAll(async () => {
  await db?.close();
});

describe('employer dashboard (E3)', () => {
  it('counts the jobs and applicants the caller may see', async () => {
    const d = await dashboard(owner.userId);
    expect(d.jobs).toMatchObject({ active: 2, draft: 1, expiring_7d: 1 });
    expect(d.applications).toMatchObject({ total: 3, new_7d: 3, shortlisted: 1, unviewed: 2 });
    expect(d.expiring_jobs).toHaveLength(1);
    expect(d.expiring_jobs[0]).toMatchObject({ id: jobB, applications: 1 });
    expect(d.recent_applications).toHaveLength(3);
    expect(d.recent_applications[0]).toHaveProperty('name');
    expect(d.credits).toBe(0);
    expect(d.recent_job_events.length).toBeGreaterThan(0);
  });

  it('limits assigned roles to their jobs and hides money without billing access', async () => {
    const r = await dashboard(recruiter);
    expect(r.jobs.active).toBe(1);
    expect(r.applications.total).toBe(2);
    expect(r.expiring_jobs).toEqual([]);
    const m = await dashboard(manager);
    expect(m.applications.total).toBe(2);
    expect(m.credits).toBeNull();
    expect((await dashboard(other.userId)).jobs.active).toBe(0);
  });

  it('is refused to anyone who is not an employer', async () => {
    const cand = await makeCompleteCandidate(db);
    await rejects(
      as(db, claims.user(cand), (tx) => rows(tx, `select public.employer_dashboard()`)),
      /not_an_employer/,
    );
  });
});

describe('employer analytics (E7)', () => {
  it('counts views and apply starts from the app events, for live jobs only', async () => {
    const viewer = await makeCompleteCandidate(db);
    await track(viewer, 'job_viewed', { job_id: jobA, source: 'list' });
    await track(viewer, 'job_viewed', { job_id: jobA, source: 'list' });
    await track(viewer, 'application_started', { job_id: jobA });
    await track(viewer, 'job_viewed', { job_id: 'not-a-uuid' });
    const draft = (await db.query<{ id: string }>(`select id from public.jobs where status = 'draft' limit 1`)).rows[0]!.id;
    await track(viewer, 'job_viewed', { job_id: draft });
    const stats = await db.query<Json>(`select job_id, views, apply_starts from public.job_daily_stats`);
    expect(stats.rows).toEqual([{ job_id: jobA, views: 2, apply_starts: 1 }]);
  });

  it('reports per-job counts, funnel and time to first application', async () => {
    const a = await analytics(owner.userId);
    expect(a.applications_visible).toBe(true);
    const byId = Object.fromEntries((a.jobs as Json[]).map((j) => [j.id, j]));
    expect(byId[jobA]).toMatchObject({ views: 2, apply_starts: 1, views_partial: false, applications: 2, shortlisted: 1, selected: 0 });
    expect(byId[jobB]).toMatchObject({ views: 0, applications: 1, shortlisted: 0 });
    expect(byId[jobA].first_application_hours).toBeGreaterThanOrEqual(0);
    expect(a.funnel).toMatchObject({ applied: 3, shortlisted: 1, interviewed: 0, selected: 0 });
    expect(a.time_to_first_application).toMatchObject({ jobs_with_applications: 2, jobs_without: 0 });
    expect(a.posting).toHaveLength(6);
    expect(a.spending).toMatchObject({ paid_orders_all_time: 0, repeat_purchaser: false });
  });

  it('counts a stage once reached, even after a later rejection', async () => {
    await call(owner.userId, `select public.employer_set_application_status($1, 'rejected', null) r`, [appA1]);
    const a = await analytics(owner.userId);
    expect(a.funnel.shortlisted).toBe(1);
  });

  it('is for Owner and HR Admin only, and hides money from an HR Admin without billing access', async () => {
    for (const who of [recruiter, manager]) {
      await rejects(as(db, claims.user(who), (tx) => rows(tx, `select public.employer_analytics(90)`)), /forbidden/);
    }
    const hr = await addMember(db, owner.companyId, 'hr_admin');
    await db.query(`update public.company_members set billing_access = 'none' where user_id = $1`, [hr]);
    const h = await analytics(hr);
    expect(h.jobs).toHaveLength(2);
    expect(h.spending).toBeNull();
    const o = await analytics(other.userId);
    expect(o.jobs).toEqual([]);
    expect(o.funnel).toMatchObject({ applied: 0 });
  });

  it('marks views as partial for jobs published before counting started', async () => {
    await db.query(`update public.jobs set published_at = now() - interval '200 days' where id = $1`, [jobB]);
    await db.query(
      `update public.app_settings set value = to_jsonb(now() - interval '10 days') where key = 'analytics.job_views_since'`,
    );
    const a = await analytics(owner.userId);
    const b = (a.jobs as Json[]).find((j) => j.id === jobB)!;
    expect(b.views_partial).toBe(true);
  });
});
