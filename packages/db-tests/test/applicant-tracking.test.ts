// Enterprise E6: employer applicant tracking (brief §9; D-14, D-50, D-85, D-95, D-110).
// Who may see which applicant, the status pipeline and corrections, internal notes, interviews
// mirrored to the employee app, and logged CV access. Synthetic data only.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rejects, rows } from '../src/harness';
import {
  addMember,
  claims,
  makeCandidate,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let db: PGlite;
let owner: { userId: string; companyId: string };
let other: { userId: string; companyId: string };
let hr: string;
let recruiter: string; // assigned to jobA
let recruiterOff: string; // not assigned
let manager: string; // hiring manager assigned to jobA
let managerOff: string; // hiring manager, not assigned
let cand: string;
let cand2: string;
let jobA: string;
let jobB: string;
let appA: string; // cand -> jobA, with CV
let appB: string; // cand2 -> jobB, no CV
let cvPath: string;

const call = (who: string, sql: string, params: unknown[] = []) =>
  as(db, claims.user(who), async (tx) => (await rows<{ r: Json }>(tx, sql, params))[0]!.r, {
    commit: true,
  });
const applicants = (who: string, p: Json = {}) =>
  call(who, `select public.employer_applicants($1) r`, [p]);
const detail = (who: string, id: string) => call(who, `select public.employer_application($1) r`, [id]);
const setStatus = (who: string, id: string, status: string, note: string | null = null) =>
  call(who, `select public.employer_set_application_status($1, $2, $3) r`, [id, status, note]);
const note = (who: string, id: string, body: string) =>
  call(who, `select public.add_application_note($1, $2) r`, [id, body]);
const schedule = (who: string, id: string, p: Json) =>
  call(who, `select public.schedule_interview($1, $2) r`, [id, p]);
const reschedule = (who: string, id: string, p: Json) =>
  call(who, `select public.reschedule_interview($1, $2) r`, [id, p]);
const cancel = (who: string, id: string, reason: string) =>
  call(who, `select public.cancel_interview($1, $2) r`, [id, reason]);
const cv = (who: string, id: string) => call(who, `select public.employer_cv_access($1) r`, [id]);
const inDays = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
const notificationTypes = async (user: string) =>
  (
    await db.query<{ type: string }>(
      `select type from public.notifications where user_id = $1 order by created_at, id`,
      [user],
    )
  ).rows.map((r) => r.type);
/** Backdates the last status change (test setup only; the trigger normally owns this column). */
const ageLastChange = (id: string, days: number) =>
  db.exec(
    `alter table public.applications disable trigger applications_enforce;
     update public.applications set status_changed_at = now() - interval '${days} days' where id = '${id}';
     alter table public.applications enable trigger applications_enforce;`,
  );
const appRow = async (id: string) =>
  (
    await db.query<Json>(
      `select status::text, interview_at, interview_location, interview_note, employer_viewed_at
       from public.applications where id = $1`,
      [id],
    )
  ).rows[0]!;

beforeAll(async () => {
  db = await bootDatabase();
  owner = await makeEmployer(db);
  other = await makeEmployer(db);
  hr = await addMember(db, owner.companyId, 'hr_admin');
  recruiter = await addMember(db, owner.companyId, 'recruiter');
  recruiterOff = await addMember(db, owner.companyId, 'recruiter');
  manager = await addMember(db, owner.companyId, 'hiring_manager');
  managerOff = await addMember(db, owner.companyId, 'hiring_manager');
  jobA = await makeJob(db, owner, { activate: true, title: 'Store helper' });
  jobB = await makeJob(db, owner, { activate: true, title: 'Delivery rider' });
  for (const u of [recruiter, manager]) {
    await db.query(`insert into public.job_assignments (job_id, user_id) values ($1, $2)`, [jobA, u]);
  }
  cand = await makeCompleteCandidate(db);
  cand2 = await makeCompleteCandidate(db);
  await db.query(
    `update public.candidate_profiles set skill_codes = (select array_agg(code) from (
       select code from public.taxonomy_options where kind = 'skill' and is_active order by sort_order limit 1) s)
     where user_id = $1`,
    [cand],
  );
  cvPath = `${cand}/cv.pdf`;
  await db.query(
    `insert into public.candidate_files (candidate_id, storage_path, original_name, mime, size_bytes, status)
     values ($1, $2, 'My CV.pdf', 'application/pdf', 1000, 'active')`,
    [cand, cvPath],
  );
  await db.query(`insert into storage.objects (bucket_id, name) values ('candidate-files', $1)`, [cvPath]);
  const apply = async (who: string, job: string) =>
    (await call(who, `select public.apply_to_job($1, gen_random_uuid()) r`, [job])).application.id as string;
  appA = await apply(cand, jobA);
  appB = await apply(cand2, jobB);
});
afterAll(async () => {
  await db?.close();
});

describe('who sees which applicants (D-95, brief §9)', () => {
  it('Owner and HR Admin see every applicant; assigned roles see only their jobs', async () => {
    const ids = async (who: string) => ((await applicants(who)).items as Json[]).map((i) => i.id).sort();
    expect(await ids(owner.userId)).toEqual([appA, appB].sort());
    expect(await ids(hr)).toEqual([appA, appB].sort());
    expect(await ids(recruiter)).toEqual([appA]);
    expect(await ids(manager)).toEqual([appA]);
    expect(await ids(recruiterOff)).toEqual([]);
    expect(await ids(managerOff)).toEqual([]);
    expect(await ids(other.userId)).toEqual([]);
  });

  it('lists the dashboard fields from the frozen snapshot, never the live profile', async () => {
    const r = await applicants(owner.userId, { job_id: jobA });
    expect(r.total).toBe(1);
    const item = (r.items as Json[])[0]!;
    expect(item).toMatchObject({
      id: appA,
      job_title: 'Store helper',
      status: 'applied',
      full_name: 'Test Candidate',
      education_code: 'class_10',
      experience_code: 'fresher',
      has_cv: true,
      viewed: false,
    });
    expect(item.locality.en).toBe('Gajuwaka');
    expect(item.skill_codes).toHaveLength(1);
    expect(Object.keys(item)).not.toContain('mobile_e164');
    // Live edits after applying do not change what the employer sees.
    await db.query(`update public.candidate_profiles set full_name = 'Changed Later' where user_id = $1`, [cand]);
    expect(((await applicants(owner.userId, { job_id: jobA })).items as Json[])[0]!.full_name).toBe('Test Candidate');
    expect((r.jobs as Json[]).map((j) => j.title).sort()).toEqual(['Delivery rider', 'Store helper']);
  });

  it('filters by job, status, education, experience, skill, name and applied date', async () => {
    const skill = ((await applicants(owner.userId, { job_id: jobA })).items as Json[])[0]!.skill_codes[0];
    const total = async (p: Json) => (await applicants(owner.userId, p)).total;
    expect(await total({ job_id: jobB })).toBe(1);
    expect(await total({ status: ['applied'] })).toBe(2);
    expect(await total({ status: ['selected'] })).toBe(0);
    expect(await total({ education: 'class_10' })).toBe(2);
    expect(await total({ education: 'graduate' })).toBe(0);
    expect(await total({ experience: 'fresher' })).toBe(2);
    expect(await total({ skill })).toBe(1);
    expect(await total({ q: 'test cand' })).toBe(2);
    expect(await total({ q: '%' })).toBe(0);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    expect(await total({ from: today, to: today })).toBe(2);
    expect(await total({ to: '2020-01-01' })).toBe(0);
    const counts = (await applicants(owner.userId, { status: ['selected'] })).counts;
    expect(counts).toEqual({ applied: 2 });
    await rejects(applicants(owner.userId, { job_id: 'not-a-uuid' }), /invalid_filter/);
  });

  it('candidates, signed-out callers and other companies get nothing', async () => {
    await rejects(applicants(cand), /not_an_employer/);
    expect(await detail(other.userId, appA)).toBeNull();
    expect(await detail(recruiterOff, appA)).toBeNull();
    await as(db, claims.anon, async (tx) => {
      await fails(tx, `select public.employer_applicants('{}')`, [], /permission denied/);
      await fails(tx, `select public.employer_cv_access($1)`, [appA], /permission denied/);
    });
  });

  it('a suspended company loses applicant access (D-50)', async () => {
    await db.query(`update public.companies set account_status = 'suspended' where id = $1`, [owner.companyId]);
    try {
      expect((await applicants(owner.userId)).items).toEqual([]);
      expect(await detail(owner.userId, appA)).toBeNull();
      expect(await setStatus(owner.userId, appA, 'shortlisted')).toEqual({ ok: false, error: 'not_found' });
      expect((await cv(owner.userId, appA)).error).toBe('not_found');
    } finally {
      await db.query(`update public.companies set account_status = 'active' where id = $1`, [owner.companyId]);
    }
  });
});

describe('candidate detail', () => {
  it('shows the shared profile, consent version, CV and permissions, and marks the application viewed', async () => {
    const d = await detail(manager, appA);
    expect(d.application).toMatchObject({ id: appA, status: 'applied' });
    expect(d.job).toMatchObject({ id: jobA, title: 'Store helper' });
    expect(d.candidate).toMatchObject({ full_name: 'Test Candidate', education_code: 'class_10' });
    expect(d.candidate.mobile_e164).toMatch(/^\+91/);
    expect(d.candidate.locality.en).toBe('Gajuwaka');
    expect(d.sharing_notice_version).toBe('v1');
    expect(d.cv).toEqual({ name: 'My CV.pdf', mime: 'application/pdf', available: true });
    expect(d.history).toHaveLength(1);
    expect(d.history[0]).toMatchObject({ from: null, to: 'applied', actor_kind: 'candidate' });
    // Hiring managers review and write notes, but do not move the pipeline (D-76 matrix).
    expect(d.can).toEqual({ manage: false, correct: false, interviews: false, notes: true });
    expect((await detail(owner.userId, appA)).can).toEqual({ manage: true, correct: true, interviews: true, notes: true });
    expect((await detail(recruiter, appA)).can).toEqual({ manage: true, correct: false, interviews: true, notes: true });
    expect((await appRow(appA)).employer_viewed_at).not.toBeNull();
    // Viewing is internal (D-14): no history row, no candidate notification.
    expect((await detail(owner.userId, appA)).history).toHaveLength(1);
  });

  it('lists the candidate’s other applications to this company only where the caller may see them', async () => {
    const app2 = (await call(cand, `select public.apply_to_job($1, gen_random_uuid()) r`, [jobB])).application.id;
    expect(((await detail(owner.userId, appA)).other_applications as Json[]).map((o) => o.id)).toEqual([app2]);
    expect((await detail(recruiter, appA)).other_applications).toEqual([]);
  });
});

describe('status pipeline (brief §9, D-14)', () => {
  it('only roles with applications.manage move applicants, along valid transitions', async () => {
    expect(await setStatus(manager, appA, 'shortlisted')).toEqual({ ok: false, error: 'forbidden' });
    expect(await setStatus(recruiterOff, appA, 'shortlisted')).toEqual({ ok: false, error: 'not_found' });
    expect(await setStatus(recruiter, appA, 'shortlisted')).toEqual({ ok: true, status: 'shortlisted', correction: false });
    expect(await setStatus(recruiter, appA, 'shortlisted')).toEqual({ ok: false, error: 'unchanged' });
    expect(await setStatus(recruiter, appA, 'interview_scheduled')).toEqual({ ok: false, error: 'use_schedule_interview' });
    expect(await setStatus(recruiter, appA, 'hired')).toEqual({ ok: false, error: 'invalid_status' });

    const h = (await detail(owner.userId, appA)).history[0];
    expect(h).toMatchObject({ from: 'applied', to: 'shortlisted', actor_kind: 'employer', correction: false });
    expect(h.actor).toBeTruthy();
    expect(await notificationTypes(cand)).toContain('application_shortlisted');
    const audit = await db.query<Json>(
      `select actor_id, before, after from audit.audit_log where action = 'application.status_changed' and target_id = $1`,
      [appA],
    );
    expect(audit.rows[0]).toMatchObject({ actor_id: recruiter, before: { status: 'applied' } });
  });

  it('a backward move is a correction: Owner/HR Admin only, with a note, inside the window', async () => {
    expect(await setStatus(recruiter, appA, 'applied', 'Moved by mistake')).toEqual({
      ok: false,
      error: 'correction_forbidden',
    });
    expect(await setStatus(hr, appA, 'applied')).toEqual({ ok: false, error: 'note_required' });
    expect(await setStatus(hr, appA, 'applied', 'Moved by mistake')).toEqual({
      ok: true,
      status: 'applied',
      correction: true,
    });
    const h = (await detail(owner.userId, appA)).history[0];
    expect(h).toMatchObject({ from: 'shortlisted', to: 'applied', correction: true, note: 'Moved by mistake' });
    expect(await notificationTypes(cand)).toContain('application_updated');

    await ageLastChange(appA, 8);
    expect(await setStatus(owner.userId, appA, 'rejected')).toMatchObject({ ok: true }); // standard: no window
    expect(await setStatus(owner.userId, appA, 'contacted', 'Rejected the wrong person')).toMatchObject({
      ok: true,
      correction: true,
    });
    await ageLastChange(appA, 8);
    expect(await setStatus(owner.userId, appA, 'applied', 'Too late to correct')).toEqual({
      ok: false,
      error: 'correction_window',
    });
  });

  it('clients cannot write applications, history, notes or interviews directly', async () => {
    await as(db, claims.user(owner.userId), async (tx) => {
      await fails(tx, `update public.applications set status = 'selected' where id = $1`, [appA], /permission denied/);
      await fails(
        tx,
        `insert into public.application_notes (application_id, company_id, author_id, body) values ($1, $2, $3, 'x')`,
        [appA, owner.companyId, owner.userId],
        /permission denied/,
      );
      await fails(tx, `update public.interviews set status = 'cancelled'`, [], /permission denied/);
    });
  });
});

describe('internal notes', () => {
  it('team members with notes.write add notes; candidates and other companies never see them', async () => {
    expect(await note(manager, appA, '  Good communication on the phone.  ')).toMatchObject({ ok: true });
    expect(await note(owner.userId, appA, '   ')).toEqual({ ok: false, error: 'validation', fields: { body: 'required' } });
    expect(await note(owner.userId, appA, 'x'.repeat(2001))).toMatchObject({ fields: { body: 'too_long' } });
    expect(await note(other.userId, appA, 'Not my company')).toEqual({ ok: false, error: 'not_found' });

    const notes = (await detail(owner.userId, appA)).notes as Json[];
    expect(notes[0]).toMatchObject({ body: 'Good communication on the phone.', mine: false });
    expect(notes[0]!.author).toBeTruthy();
    const visible = async (who: string) =>
      as(db, claims.user(who), async (tx) => (await rows(tx, `select id from public.application_notes`)).length);
    expect(await visible(cand)).toBe(0);
    expect(await visible(other.userId)).toBe(0);
    expect(await visible(recruiterOff)).toBe(0);
    expect(await visible(owner.userId)).toBe(1);
    expect(JSON.stringify(await call(cand, `select public.my_application($1) r`, [appA]))).not.toContain(
      'Good communication',
    );
    // Append-only, even for the database owner.
    await rejects(db.query(`delete from public.application_notes`), /append-only|not allowed|forbid/i);
    const audit = await db.query(`select 1 from audit.audit_log where action = 'application.note_added'`);
    expect(audit.rows).toHaveLength(1);
  });
});

describe('interviews (D-85)', () => {
  let iv: string;
  const slot = { kind: 'in_person', starts_at: inDays(3), duration_minutes: '45', location: 'Gate 2, Gajuwaka warehouse', instructions: 'Bring an ID card.', notes: 'Ask about night shifts.' };

  it('validates and refuses roles without interviews.manage', async () => {
    expect(await schedule(manager, appA, slot)).toEqual({ ok: false, error: 'forbidden' });
    const bad = await schedule(recruiter, appA, { kind: 'in_person', starts_at: inDays(-1), duration_minutes: '5' });
    expect(bad).toMatchObject({ ok: false, error: 'validation' });
    expect(bad.fields).toEqual({ starts_at: 'past', duration_minutes: 'range', location: 'required' });
    expect((await schedule(recruiter, appA, { kind: 'zoom', starts_at: 'soon' })).fields).toMatchObject({
      kind: 'invalid',
      starts_at: 'invalid',
    });
    expect((await schedule(recruiter, appA, { ...slot, starts_at: inDays(200) })).fields).toEqual({ starts_at: 'range' });
  });

  it('scheduling moves the applicant to Interview Scheduled and tells the candidate', async () => {
    const r = await schedule(recruiter, appA, slot);
    expect(r).toMatchObject({ ok: true });
    iv = r.interview_id;
    const a = await appRow(appA);
    expect(a.status).toBe('interview_scheduled');
    expect(new Date(a.interview_at).toISOString()).toBe(slot.starts_at);
    expect(a.interview_location).toBe(slot.location);
    expect(a.interview_note).toBe(slot.instructions);
    expect((await notificationTypes(cand)).at(-1)).toBe('application_interview_scheduled');
    // The employee app shows the details but never the internal notes.
    const mine = await call(cand, `select public.my_application($1) r`, [appA]);
    expect(mine).toMatchObject({ status: 'interview_scheduled', interview_location: slot.location });
    expect(JSON.stringify(mine)).not.toContain('night shifts');
    expect(await schedule(owner.userId, appA, slot)).toMatchObject({ ok: false, error: 'interview_exists' });
  });

  it('rescheduling updates the details, records history and notifies again', async () => {
    const before = (await notificationTypes(cand)).length;
    const r = await reschedule(recruiter, iv, { ...slot, kind: 'phone', location: null, starts_at: inDays(4) });
    expect(r).toMatchObject({ ok: true });
    const d = await detail(owner.userId, appA);
    expect(d.interviews[0]).toMatchObject({ id: iv, kind: 'phone', status: 'rescheduled', reschedule_count: 1 });
    expect(d.history[0]).toMatchObject({ from: 'interview_scheduled', to: 'interview_scheduled' });
    expect((await appRow(appA)).interview_location).toBeNull();
    expect((await notificationTypes(cand)).length).toBe(before + 1);
    expect(await reschedule(manager, iv, slot)).toEqual({ ok: false, error: 'forbidden' });
  });

  it('upcoming interviews are listed for the team members who may see the applicant', async () => {
    const ids = async (who: string) =>
      ((await call(who, `select public.employer_interviews('upcoming', 10) r`)) as Json[]).map((i) => i.id);
    expect(await ids(owner.userId)).toEqual([iv]);
    expect(await ids(manager)).toEqual([iv]);
    expect(await ids(managerOff)).toEqual([]);
    expect(await ids(other.userId)).toEqual([]);
    const [item] = (await call(owner.userId, `select public.employer_interviews('upcoming', 10) r`)) as Json[];
    expect(item).toMatchObject({ candidate_name: 'Test Candidate', job_title: 'Store helper' });
  });

  it('cancelling needs a reason, clears the candidate’s details and tells them there is an update', async () => {
    expect((await cancel(recruiter, iv, ' ')).fields).toEqual({ reason: 'required' });
    expect(await cancel(recruiter, iv, 'Manager unavailable')).toMatchObject({ ok: true });
    expect(await cancel(recruiter, iv, 'Again')).toEqual({ ok: false, error: 'not_active' });
    const a = await appRow(appA);
    expect(a).toMatchObject({ status: 'interview_scheduled', interview_at: null, interview_location: null });
    expect((await notificationTypes(cand)).at(-1)).toBe('application_updated');
    const n = await db.query<Json>(`select params from public.notifications where user_id = $1 order by created_at desc limit 1`, [cand]);
    expect(JSON.stringify(n.rows[0]!.params)).not.toContain('unavailable');
  });

  it('a new round can follow a past interview; closing the application closes upcoming interviews', async () => {
    const first = (await schedule(recruiter, appA, slot)).interview_id;
    await db.query(`update public.interviews set starts_at = now() - interval '1 day' where id = $1`, [first]);
    const second = (await schedule(recruiter, appA, { ...slot, starts_at: inDays(6) })).interview_id;
    expect(second).toBeTruthy();
    const status = async (id: string) =>
      (await db.query<{ status: string; cancel_reason: string | null }>(`select status, cancel_reason from public.interviews where id = $1`, [id])).rows[0];
    expect(await status(first)).toMatchObject({ status: 'completed' });
    expect(await setStatus(recruiter, appA, 'selected')).toMatchObject({ ok: true });
    expect(await status(second)).toEqual({ status: 'cancelled', cancel_reason: 'application_status_changed' });
    expect(await schedule(recruiter, appA, slot)).toEqual({ ok: false, error: 'application_closed' });
    const past = (await call(owner.userId, `select public.employer_interviews('past', 10) r`)) as Json[];
    expect(past.map((i) => i.id)).toEqual(expect.arrayContaining([iv, first, second]));
  });
});

describe('CV access (brief §9: private storage, short-lived links, logged)', () => {
  it('authorises team members who may see the applicant and logs every access', async () => {
    const r = await cv(manager, appA);
    expect(r).toEqual({ ok: true, path: cvPath, name: 'My CV.pdf', mime: 'application/pdf' });
    const log = await db.query<Json>(
      `select actor_id, subject_candidate_id, access_kind from audit.data_access_log where application_id = $1`,
      [appA],
    );
    expect(log.rows).toEqual([{ actor_id: manager, subject_candidate_id: cand, access_kind: 'cv_signed_url' }]);
    const audit = await db.query(`select 1 from audit.audit_log where action = 'application.cv_downloaded' and target_id = $1`, [appA]);
    expect(audit.rows).toHaveLength(1);
  });

  it('refuses other companies, unassigned members, missing CVs and unavailable files', async () => {
    expect(await cv(other.userId, appA)).toEqual({ ok: false, error: 'not_found' });
    expect(await cv(recruiterOff, appA)).toEqual({ ok: false, error: 'not_found' });
    expect(await cv(owner.userId, appB)).toEqual({ ok: false, error: 'no_cv' });
    await rejects(cv(cand, appA), /not_an_employer/);
    await db.query(`update public.candidate_files set scan_status = 'infected' where storage_path = $1`, [cvPath]);
    expect(await cv(owner.userId, appA)).toEqual({ ok: false, error: 'cv_unavailable' });
    await db.query(`update public.candidate_files set scan_status = 'not_scanned' where storage_path = $1`, [cvPath]);
    await db.query(`delete from storage.objects where name = $1`, [cvPath]);
    expect(await cv(owner.userId, appA)).toEqual({ ok: false, error: 'cv_unavailable' });
    await db.query(`insert into storage.objects (bucket_id, name) values ('candidate-files', $1)`, [cvPath]);
    // Employers still have no storage access of their own (signed URLs only).
    await as(db, claims.user(owner.userId), async (tx) => {
      expect(await rows(tx, `select name from storage.objects where bucket_id = 'candidate-files'`)).toEqual([]);
    });
  });

  it('limits downloads per login per day (no bulk export)', async () => {
    await db.query(`update public.app_settings set value = '2' where key = 'applications.cv_daily_limit'`);
    try {
      expect((await cv(hr, appA)).ok).toBe(true);
      expect((await cv(hr, appA)).ok).toBe(true);
      expect(await cv(hr, appA)).toEqual({ ok: false, error: 'rate_limited' });
    } finally {
      await db.query(`update public.app_settings set value = '200' where key = 'applications.cv_daily_limit'`);
    }
  });
});

describe('scope guards', () => {
  it('an employer without a company, or a deactivated member, sees no applicants', async () => {
    const loner = await makeEmployer(db);
    await db.query(`delete from public.company_members where user_id = $1`, [loner.userId]);
    await rejects(applicants(loner.userId), /forbidden/);
    const gone = await addMember(db, owner.companyId, 'hr_admin', { status: 'deactivated' });
    await rejects(applicants(gone), /forbidden/);
    expect(await detail(gone, appA)).toBeNull();
  });

  it('a candidate who never applied is never visible (candidate database stays closed)', async () => {
    const stranger = await makeCandidate(db);
    const all = ((await applicants(owner.userId, { limit: 100 })).items as Json[]).map((i) => i.full_name);
    expect(all.length).toBeGreaterThan(0);
    const r = await db.query(`select 1 from public.applications where candidate_id = $1`, [stranger]);
    expect(r.rows).toEqual([]);
  });
});
