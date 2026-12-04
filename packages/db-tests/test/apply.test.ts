// Employee S6: apply_to_job, my_applications, my_application (EMP-012/013/014/015).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rows } from '../src/harness';
import {
  claims,
  makeCandidate,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

type Summary = { id: string; job_id: string; status: string; job_open: boolean; job_title: string };
type ApplyResult = { ok: boolean; existing?: boolean; error?: string; application?: Summary };

let db: PGlite;
let employer: { userId: string; companyId: string };
let cand: string;
let other: string;
let job: string;

const call = <T>(who: string, sql: string, params: unknown[] = []) =>
  as(db, claims.user(who), async (tx) => (await rows<{ r: T }>(tx, sql, params))[0]!.r, {
    commit: true,
  });
/** Pause or resume a job as its employer would (status changes are actor-checked). */
const setStatus = async (id: string, status: 'paused' | 'active') => {
  await db.query(`select set_config('samarth.actor_kind', 'employer', false)`);
  await db.query(`update public.jobs set status = $2 where id = $1`, [id, status]);
  await db.query(`select set_config('samarth.actor_kind', '', false)`);
};
const apply = (who: string, jobId: string, key: string = crypto.randomUUID()) =>
  call<ApplyResult>(who, `select public.apply_to_job($1, $2) r`, [jobId, key]);

beforeAll(async () => {
  db = await bootDatabase();
  employer = await makeEmployer(db);
  cand = await makeCompleteCandidate(db);
  other = await makeCompleteCandidate(db);
  job = await makeJob(db, employer, { activate: true, title: 'Store helper' });
  await db.query(
    `insert into public.candidate_files (candidate_id, storage_path, original_name, mime, size_bytes, status)
     values ($1::uuid, $1::text || '/cv.pdf', 'My CV.pdf', 'application/pdf', 1000, 'active')`,
    [cand],
  );
});
afterAll(async () => {
  await db.close();
});

describe('apply_to_job', () => {
  it('applies with a frozen snapshot, the active CV, history, consent, outbox and audit', async () => {
    const key = crypto.randomUUID();
    const r = await apply(cand, job, key);
    expect(r).toMatchObject({ ok: true, existing: false });
    expect(r.application).toMatchObject({
      job_id: job,
      status: 'applied',
      job_open: true,
      job_title: 'Store helper',
    });
    const id = r.application!.id;

    const [a] = (
      await db.query<{
        company_id: string;
        cv_file_id: string | null;
        profile_snapshot: { full_name: string; mobile_e164: string; cv: { name: string } | null };
      }>(`select company_id, cv_file_id, profile_snapshot from public.applications where id = $1`, [
        id,
      ])
    ).rows;
    expect(a!.company_id).toBe(employer.companyId);
    expect(a!.cv_file_id).not.toBeNull();
    expect(a!.profile_snapshot.full_name).toBeTruthy();
    expect(a!.profile_snapshot.mobile_e164).toMatch(/^\+91/);
    expect(a!.profile_snapshot.cv?.name).toBe('My CV.pdf');

    const history = await db.query(
      `select to_status, actor_kind from public.application_status_history where application_id = $1`,
      [id],
    );
    expect(history.rows).toEqual([{ to_status: 'applied', actor_kind: 'candidate' }]);
    const consent = await db.query(
      `select version, granted from public.consents where user_id = $1 and purpose = 'application_sharing_notice'`,
      [cand],
    );
    expect(consent.rows).toEqual([{ version: 'v1', granted: true }]);
    const outbox = await db.query<{ recipient_user_id: string; params: Record<string, string> }>(
      `select recipient_user_id, params from public.notification_outbox where template = 'employer_new_application'`,
    );
    expect(outbox.rows).toHaveLength(1);
    expect(outbox.rows[0]!.recipient_user_id).toBe(employer.userId);
    // Ids only: no personal data in notification payloads.
    expect(Object.keys(outbox.rows[0]!.params).sort()).toEqual(['application_id', 'job_id']);
    const audit = await db.query(
      `select count(*)::int n from audit.audit_log where action = 'application.submitted' and target_id = $1`,
      [id],
    );
    expect(audit.rows).toEqual([{ n: 1 }]);
    const jobRow = await db.query(`select has_applications from public.jobs where id = $1`, [job]);
    expect(jobRow.rows).toEqual([{ has_applications: true }]);

    // Same key again (double tap): the same application, nothing new written.
    const again = await apply(cand, job, key);
    expect(again).toMatchObject({ ok: true, existing: false, application: { id } });
  });

  it('a second application to the same job returns the existing one (EMP-013)', async () => {
    const r = await apply(cand, job);
    expect(r).toMatchObject({ ok: true, existing: true, application: { job_id: job } });
    const n = await db.query(
      `select count(*)::int n from public.applications where candidate_id = $1 and job_id = $2`,
      [cand, job],
    );
    expect(n.rows).toEqual([{ n: 1 }]);
    const consents = await db.query(
      `select count(*)::int n from public.consents where user_id = $1 and purpose = 'application_sharing_notice'`,
      [cand],
    );
    expect(consents.rows).toEqual([{ n: 1 }]);
  });

  it('rejects a key reused for a different job', async () => {
    const [{ idempotency_key }] = (
      await db.query<{ idempotency_key: string }>(
        `select idempotency_key from public.applications where candidate_id = $1`,
        [cand],
      )
    ).rows as [{ idempotency_key: string }];
    const second = await makeJob(db, employer, { activate: true });
    expect(await apply(cand, second, idempotency_key)).toEqual({
      ok: false,
      error: 'invalid_request',
    });
  });

  it('applies without a CV when there is none', async () => {
    const r = await apply(other, job);
    expect(r.ok).toBe(true);
    const a = await db.query<{ cv_file_id: string | null; cv: unknown }>(
      `select cv_file_id, profile_snapshot -> 'cv' cv from public.applications where id = $1`,
      [r.application!.id],
    );
    expect(a.rows).toEqual([{ cv_file_id: null, cv: null }]);
  });

  it('blocks paused, closed, expired and past-deadline jobs (job_closed)', async () => {
    const paused = await makeJob(db, employer, { activate: true });
    await setStatus(paused, 'paused');
    const expired = await makeJob(db, employer, { activate: true });
    await db.query(
      `update public.jobs set expires_at = now() - interval '1 minute' where id = $1`,
      [expired],
    );
    const deadline = await makeJob(db, employer, { activate: true });
    await db.query(
      `update public.jobs set application_deadline = (now() at time zone 'Asia/Kolkata')::date - 1 where id = $1`,
      [deadline],
    );
    const draft = await makeJob(db, employer);
    for (const id of [paused, expired, deadline, draft]) {
      expect(await apply(other, id)).toEqual({ ok: false, error: 'job_closed' });
    }
    // The deadline day itself is still open.
    const today = await makeJob(db, employer, { activate: true });
    await db.query(
      `update public.jobs set application_deadline = (now() at time zone 'Asia/Kolkata')::date where id = $1`,
      [today],
    );
    expect((await apply(other, today)).ok).toBe(true);
  });

  it('needs a complete profile (gate enforced on the server)', async () => {
    const incomplete = await makeCandidate(db);
    expect(await apply(incomplete, job)).toEqual({ ok: false, error: 'profile_incomplete' });
  });

  it('only candidates can apply; employers and anonymous callers cannot', async () => {
    await as(db, claims.user(employer.userId), (tx) =>
      fails(tx, `select public.apply_to_job($1, gen_random_uuid())`, [job], /not_a_candidate/),
    );
    await as(db, claims.anon, (tx) =>
      fails(tx, `select public.apply_to_job($1, gen_random_uuid())`, [job], /permission denied/),
    );
  });

  it('rate-limits applications per day', async () => {
    const busy = await makeCompleteCandidate(db);
    await db.query(
      `update public.app_settings set value = '2' where key = 'applications.daily_limit'`,
    );
    try {
      for (let i = 0; i < 2; i++) {
        const j = await makeJob(db, employer, { activate: true });
        expect((await apply(busy, j)).ok).toBe(true);
      }
      const j = await makeJob(db, employer, { activate: true });
      expect(await apply(busy, j)).toEqual({ ok: false, error: 'rate_limited' });
    } finally {
      await db.query(
        `update public.app_settings set value = '30' where key = 'applications.daily_limit'`,
      );
    }
  });

  it('clients still cannot insert or change applications directly', async () => {
    await as(db, claims.user(cand), async (tx) => {
      await fails(
        tx,
        `insert into public.applications (job_id, company_id, candidate_id, profile_snapshot, idempotency_key)
         values ($1, $2, $3, '{}', gen_random_uuid())`,
        [job, employer.companyId, cand],
        /permission denied/,
      );
      await fails(
        tx,
        `update public.applications set status = 'selected'`,
        [],
        /permission denied/,
      );
    });
  });
});

describe('my_applications / my_application', () => {
  it('lists only the caller’s applications with job state', async () => {
    const mine = await call<Summary[]>(cand, `select public.my_applications() r`);
    expect(mine.map((a) => a.job_id)).toEqual([job]);
    expect(mine[0]).toMatchObject({ status: 'applied', job_open: true, job_title: 'Store helper' });

    await setStatus(job, 'paused');
    const after = await call<Summary[]>(cand, `select public.my_applications() r`);
    expect(after[0]!.job_open).toBe(false);
    await setStatus(job, 'active');
  });

  it('shows the timeline and what was sent; nothing for other people’s applications', async () => {
    const [{ id }] = (await call<Summary[]>(cand, `select public.my_applications() r`)) as [
      Summary,
    ];
    const detail = await call<{
      history: { status: string }[];
      snapshot: { cv: { name: string } };
    } | null>(cand, `select public.my_application($1) r`, [id]);
    expect(detail!.history.map((h) => h.status)).toEqual(['applied']);
    expect(detail!.snapshot.cv.name).toBe('My CV.pdf');
    expect(await call(other, `select public.my_application($1) r`, [id])).toBeNull();
  });
});
