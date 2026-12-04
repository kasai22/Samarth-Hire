// D-98: moderation of live job edits. Minor corrections the employer confirms go live at once with a
// revision and audit record; material changes wait for an admin (jobs.moderate) while the approved
// version stays live; address changes pause the listing; D-16 locks hold throughout. Synthetic data.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, rejects, rows } from '../src/harness';
import {
  addMember,
  claims,
  jobPayload,
  localityId,
  makeAdmin,
  makeApplication,
  makeCompleteCandidate,
  makeEmployer,
} from '../src/fixtures';

let db: PGlite;
let moderator: string;
beforeAll(async () => {
  db = await bootDatabase();
  moderator = await makeAdmin(db);
});
afterAll(async () => {
  await db?.close();
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rpc = async (
  userId: string,
  sql: string,
  params: unknown[] = [],
  aal: 'aal1' | 'aal2' = 'aal1',
) =>
  as(db, claims.user(userId, aal), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, {
    commit: true,
  });
const review = (admin: string, id: string, decision: string, reason: string | null = null) =>
  rpc(
    admin,
    `select public.admin_review_job_revision($1, $2, $3) as r`,
    [id, decision, reason],
    'aal2',
  );

/** A published job (as fulfilment would leave it) and the payload that matches it. */
async function liveJob(): Promise<{
  emp: { userId: string; companyId: string };
  id: string;
  base: Json;
}> {
  const emp = await makeEmployer(db);
  const base = await jobPayload(db, {
    description: 'Pick and pack orders in our Gajuwaka warehouse. Training provided on day one.',
    responsibilities: 'Picking, packing and loading trucks.',
  });
  const id = (await rpc(emp.userId, `select public.save_job(null, $1) as r`, [base]))
    .job_id as string;
  await db.query(`update public.jobs set status = 'payment_pending' where id = $1`, [id]);
  await db.query(
    `update public.jobs set status = 'active', published_at = now(), validity_ends_at = now() + interval '30 days',
       expires_at = least(now() + interval '30 days', app.deadline_end(application_deadline)) where id = $1`,
    [id],
  );
  return { emp, id, base };
}
const save = (userId: string, id: string, p: Json) =>
  rpc(userId, `select public.save_job($1, $2) as r`, [id, p]);
const job = async (id: string) =>
  (
    await db.query<Json>(
      `select status, version, description, responsibilities, address_text, locality_id, contact_phone,
     vacancies, salary_min, qualifications, featured_until from public.jobs where id = $1`,
      [id],
    )
  ).rows[0]!;
const revisions = async (id: string) =>
  (
    await db.query<Json>(
      `select * from public.job_revisions where job_id = $1 order by submitted_at`,
      [id],
    )
  ).rows;
/** What a signed-in candidate sees in the public listing (null when the job is not listed). */
async function listed(id: string): Promise<Json | null> {
  const candidate = await makeCompleteCandidate(db);
  const r = await as(db, claims.user(candidate), (tx) =>
    rows<Json>(tx, `select description, address_text from public.public_jobs where id = $1`, [id]),
  );
  return r[0] ?? null;
}
const inbox = async (userId: string, type: string) =>
  (
    await db.query<Json>(
      `select params, link from public.notifications where user_id = $1 and type = $2`,
      [userId, type],
    )
  ).rows;

describe('minor corrections (D-98)', () => {
  it('a confirmed spelling fix goes live at once with a revision and audit record', async () => {
    const { emp, id, base } = await liveJob();
    const fixed =
      'Pick and pack orders in our Gajuwaka warehouse. Training is provided on day one!';
    const r = await save(emp.userId, id, { ...base, description: fixed, minor_correction: true });
    expect(r).toMatchObject({ ok: true, review: 'none' });
    expect(await job(id)).toMatchObject({ description: fixed, version: 2, status: 'active' });
    const [rev] = await revisions(id);
    expect(rev).toMatchObject({
      classification: 'minor',
      status: 'applied',
      minor_confirmed: true,
      submitted_by: emp.userId,
      base_version: 1,
      applied_version: 2,
    });
    expect(rev!.changes.description).toEqual({ old: base.description, new: fixed });
    const audit = await db.query<Json>(
      `select before, after, actor_id from audit.audit_log where action = 'job.minor_correction' and target_id = $1`,
      [rev!.id],
    );
    expect(audit.rows[0]).toMatchObject({
      actor_id: emp.userId,
      before: { description: base.description },
    });
  });

  it('refuses a "minor" declaration that changes meaning; nothing is saved', async () => {
    const { emp, id, base } = await liveJob();
    for (const description of [
      'Pick and pack orders in our Gajuwaka warehouse. Training provided on day two.',
      'Pick and pack orders in our Gajuwaka warehouse. No training provided.',
      'Drive the delivery van from our Gajuwaka warehouse. Training provided on day one.',
    ]) {
      expect(
        await save(emp.userId, id, { ...base, description, minor_correction: true }),
      ).toMatchObject({
        ok: false,
        error: 'not_minor',
        fields: { description: 'not_minor' },
      });
    }
    // Structured fields are never minor, whatever is declared.
    expect(
      await save(emp.userId, id, {
        ...base,
        contact_phone: '+919999911111',
        minor_correction: true,
      }),
    ).toMatchObject({
      error: 'not_minor',
      fields: { contact_phone: 'not_minor' },
    });
    expect(await job(id)).toMatchObject({ description: base.description, version: 1 });
    expect(await revisions(id)).toHaveLength(0);
  });

  it('vacancies and a later deadline apply at once without review', async () => {
    const { emp, id, base } = await liveJob();
    const later = new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10);
    expect(
      await save(emp.userId, id, { ...base, vacancies: 9, application_deadline: later }),
    ).toMatchObject({
      ok: true,
      review: 'none',
    });
    expect((await job(id)).vacancies).toBe(9);
    expect(await revisions(id)).toHaveLength(0);
    expect(
      await save(emp.userId, id, { ...base, vacancies: 9, application_deadline: later }),
    ).toMatchObject({ unchanged: true });
  });
});

describe('material changes wait for review (D-98)', () => {
  it('keeps the approved version live, then applies it on approval', async () => {
    const { emp, id, base } = await liveJob();
    const proposed = 'Drive the delivery van and pack orders. Two-wheeler licence required.';
    const r = await save(emp.userId, id, { ...base, description: proposed, vacancies: 4 });
    expect(r).toMatchObject({ ok: true, review: 'pending', paused: false });
    // The vacancy change is live; the description is not.
    expect(await job(id)).toMatchObject({
      description: base.description,
      vacancies: 4,
      version: 2,
      status: 'active',
    });
    expect(await listed(id)).toMatchObject({ description: base.description });
    expect((await inbox(moderator, 'admin_job_edit_submitted'))[0]).toMatchObject({
      link: `/job-edits/${r.revision_id}`,
    });

    const mine = await rpc(emp.userId, `select public.employer_job_revisions($1) as r`, [id]);
    expect(mine.open).toMatchObject({
      id: r.revision_id,
      status: 'pending',
      fields: ['description'],
    });

    expect(await review(moderator, r.revision_id, 'approve')).toMatchObject({ ok: true });
    expect(await job(id)).toMatchObject({ description: proposed, version: 3 });
    const [rev] = await revisions(id);
    expect(rev).toMatchObject({ status: 'approved', reviewed_by: moderator, applied_version: 3 });
    expect(await inbox(emp.userId, 'job_edit_approved')).toHaveLength(1);
    const v = await db.query<Json>(
      `select snapshot ->> 'description' d from public.job_versions where job_id = $1 and version = 3`,
      [id],
    );
    expect(v.rows[0]!.d).toBe(proposed);
    // A decision is final.
    expect(await review(moderator, r.revision_id, 'reject', 'Second thoughts')).toMatchObject({
      error: 'already_decided',
    });
  });

  it('rejection keeps the approved version, needs a reason and tells the employer why', async () => {
    const { emp, id, base } = await liveJob();
    const r = await save(emp.userId, id, {
      ...base,
      responsibilities: 'Sell company products door to door on commission only.',
    });
    expect(await review(moderator, r.revision_id, 'reject', '')).toMatchObject({
      error: 'validation',
      fields: { reason: 'required' },
    });
    expect(
      await review(
        moderator,
        r.revision_id,
        'reject',
        'Commission-only work does not match the listed salary.',
      ),
    ).toMatchObject({ ok: true });
    expect(await job(id)).toMatchObject({ responsibilities: base.responsibilities });
    expect((await revisions(id))[0]).toMatchObject({
      status: 'rejected',
      review_reason: 'Commission-only work does not match the listed salary.',
    });
    expect((await inbox(emp.userId, 'job_edit_rejected'))[0]!.params).toMatchObject({
      reason: 'Commission-only work does not match the listed salary.',
    });
    const audit = await db.query(
      `select 1 from audit.audit_log where action = 'job.revision_rejected' and reason = 'Commission-only work does not match the listed salary.'`,
    );
    expect(audit.rows).toHaveLength(1);
  });

  it('clarification, a new submission supersedes the old one, and withdrawal', async () => {
    const { emp, id, base } = await liveJob();
    const first = await save(emp.userId, id, { ...base, qualifications: 'Must lift 25 kg.' });
    expect(
      await review(moderator, first.revision_id, 'clarify', 'Why did the weight change?'),
    ).toMatchObject({ ok: true });
    expect((await inbox(emp.userId, 'job_edit_clarification'))[0]!.params).toMatchObject({
      note: 'Why did the weight change?',
    });
    const mine = await rpc(emp.userId, `select public.employer_job_revisions($1) as r`, [id]);
    expect(mine.open).toMatchObject({
      status: 'clarification_requested',
      clarification_note: 'Why did the weight change?',
    });

    const second = await save(emp.userId, id, {
      ...base,
      qualifications: 'Must lift 25 kg (new loading bay).',
    });
    const all = await revisions(id);
    expect(all.map((x) => x.status)).toEqual(['superseded', 'pending']);
    expect(await review(moderator, first.revision_id, 'approve')).toMatchObject({
      error: 'already_decided',
    });

    expect(
      await rpc(emp.userId, `select public.withdraw_job_revision($1) as r`, [id]),
    ).toMatchObject({ ok: true });
    expect((await revisions(id)).find((x) => x.id === second.revision_id)).toMatchObject({
      status: 'withdrawn',
    });
    expect(
      await rpc(emp.userId, `select public.withdraw_job_revision($1) as r`, [id]),
    ).toMatchObject({ error: 'no_revision' });
    expect((await job(id)).qualifications).toBeNull(); // the live version never changed
  });

  it('an address change pauses the listing until it is approved', async () => {
    const { emp, id, base } = await liveJob();
    const r = await save(emp.userId, id, {
      ...base,
      address_text: 'Plot 7, Autonagar, Visakhapatnam',
    });
    expect(r).toMatchObject({ review: 'pending', paused: true });
    expect((await job(id)).status).toBe('paused');
    expect(await listed(id)).toBeNull();
    expect(
      await rpc(emp.userId, `select public.job_action($1, 'resume') as r`, [id]),
    ).toMatchObject({ error: 'under_review' });
    expect(await review(moderator, r.revision_id, 'approve')).toMatchObject({
      ok: true,
      resumed: true,
    });
    expect(await job(id)).toMatchObject({
      status: 'active',
      address_text: 'Plot 7, Autonagar, Visakhapatnam',
    });
    expect(await listed(id)).toMatchObject({ address_text: 'Plot 7, Autonagar, Visakhapatnam' });
    const hist = await db.query<Json>(
      `select from_status::text f, to_status::text t, actor_kind::text a, reason_code from public.job_status_history
       where job_id = $1 and actor_kind = 'system' and to_status in ('paused', 'active') and from_status in ('active', 'paused')
       order by created_at`,
      [id],
    );
    expect(hist.rows.map((h) => [h.f, h.t, h.reason_code])).toEqual([
      ['active', 'paused', 'address_review'],
      ['paused', 'active', 'address_approved'],
    ]);
  });

  it('a rejected or withdrawn address change resumes the listing; closing withdraws the edit', async () => {
    const { emp, id, base } = await liveJob();
    const r = await save(emp.userId, id, {
      ...base,
      locality_id: await localityId(db, 'MVP Colony'),
    });
    expect((await job(id)).status).toBe('paused');
    expect(
      await review(moderator, r.revision_id, 'reject', 'Address could not be verified.'),
    ).toMatchObject({ resumed: true });
    expect((await job(id)).status).toBe('active');

    await save(emp.userId, id, { ...base, address_text: 'Shop 3, Gajuwaka main road' });
    expect((await job(id)).status).toBe('paused');
    // A later submission without the address change ends the review pause.
    await save(emp.userId, id, {
      ...base,
      description: 'New description for the warehouse role with more detail.',
    });
    expect((await job(id)).status).toBe('active');

    expect(
      await rpc(emp.userId, `select public.job_action($1, 'close', 'filled') as r`, [id]),
    ).toMatchObject({ ok: true });
    expect((await revisions(id)).at(-1)).toMatchObject({ status: 'withdrawn' });
  });
});

describe('locks, conflicts and permissions (D-98, D-16)', () => {
  it('moderation never bypasses D-16 locks', async () => {
    const { emp, id, base } = await liveJob();
    const r = await save(emp.userId, id, { ...base, salary_min: 13000 });
    expect(r).toMatchObject({ review: 'pending' });
    // An application arrives while the edit waits: the salary is now locked.
    await makeApplication(db, id, await makeCompleteCandidate(db));
    expect(await review(moderator, r.revision_id, 'approve')).toMatchObject({
      ok: false,
      error: 'locked',
      fields: { salary_min: 'locked' },
    });
    expect((await job(id)).salary_min).toBe(base.salary_min);
    // And new submissions of locked fields are refused outright.
    expect(await save(emp.userId, id, { ...base, salary_min: 14000 })).toMatchObject({
      error: 'locked',
    });
    expect(
      await review(moderator, r.revision_id, 'reject', 'Salary is locked after applications.'),
    ).toMatchObject({ ok: true });
  });

  it('refuses to approve over a change made after submission', async () => {
    const { emp, id, base } = await liveJob();
    const r = await save(emp.userId, id, { ...base, contact_phone: '+919999922222' });
    await db.query(`update public.jobs set contact_phone = '+919999933333' where id = $1`, [id]);
    expect(await review(moderator, r.revision_id, 'approve')).toMatchObject({
      error: 'conflict',
      fields: { contact_phone: 'changed' },
    });
  });

  it('only the Admin with MFA decides; employers see only their own', async () => {
    const { emp, id, base } = await liveJob();
    const r = await save(emp.userId, id, { ...base, contact_name: 'Ravi Kumar' });
    await rejects(review(emp.userId, r.revision_id, 'approve'), /forbidden/);
    await rejects(
      rpc(
        moderator,
        `select public.admin_review_job_revision($1, 'approve', null) as r`,
        [r.revision_id],
        'aal1',
      ),
      /forbidden/,
    );
    await rejects(
      rpc(emp.userId, `select public.admin_review_job_revision($1, 'approve', null) as r`, [
        r.revision_id,
      ]),
      /forbidden/,
    );
    // The Admin (D-109) sees the queue and may decide; employers cannot read it.
    const list = await rpc(moderator, `select public.admin_job_revisions('open') as r`, [], 'aal2');
    expect((list as Json[]).some((x) => x.id === r.revision_id)).toBe(true);
    expect(
      (await rpc(moderator, `select public.admin_job_revision($1) as r`, [r.revision_id], 'aal2'))
        .can_moderate,
    ).toBe(true);
    await rejects(rpc(emp.userId, `select public.admin_job_revisions('open') as r`, []), /forbidden/);

    const other = await makeEmployer(db);
    expect(
      await rpc(other.userId, `select public.employer_job_revisions($1) as r`, [id]),
    ).toBeNull();
    expect(
      await rpc(other.userId, `select public.withdraw_job_revision($1) as r`, [id]),
    ).toMatchObject({ error: 'not_found' });
    const hm = await addMember(db, emp.companyId, 'hiring_manager');
    expect(await rpc(hm, `select public.save_job($1, $2) as r`, [id, base])).toMatchObject({
      error: 'not_found',
    });
    // No direct table access for clients.
    await rejects(
      as(db, claims.user(emp.userId), (tx) => tx.query(`select * from public.job_revisions`)),
      /permission denied/,
    );
  });

  it('submitted revisions cannot be rewritten or deleted', async () => {
    const { emp, id, base } = await liveJob();
    const r = await save(emp.userId, id, { ...base, contact_name: 'Sita Devi' });
    await rejects(
      db.query(`update public.job_revisions set changes = '{"x":1}' where id = $1`, [
        r.revision_id,
      ]),
      /cannot change/,
    );
    await rejects(
      db.query(`delete from public.job_revisions where id = $1`, [r.revision_id]),
      /cannot be deleted/,
    );
    await rejects(
      db.query(`update public.job_revisions set status = 'pending' where status = 'applied'`),
      /illegal revision transition|cannot change/,
    );
  });

  it('an edit cannot cut a paid featured period short (D-105)', async () => {
    const { emp, id, base } = await liveJob();
    await db.query(
      `update public.jobs set featured_until = now() + interval '7 days' where id = $1`,
      [id],
    );
    const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    expect(await save(emp.userId, id, { ...base, application_deadline: soon })).toMatchObject({
      error: 'validation',
      fields: { application_deadline: 'featured_active' },
    });
  });
});
