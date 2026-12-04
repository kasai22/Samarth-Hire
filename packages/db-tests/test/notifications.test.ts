// Employee S8: notifications (brief §12, D-75): every event stores an in-app notification, queues a
// push only when the candidate allows it, and the dispatcher RPCs are service-role only. All accounts
// are synthetic.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rows } from '../src/harness';
import {
  categoryId,
  claims,
  fillRequiredProfile,
  makeAdmin,
  makeApplication,
  makeCandidate,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

type Note = { type: string; params: Record<string, unknown>; link: string; read_at: string | null };
type Push = { template: string; params: Record<string, unknown>; dedupe_key: string };
type Claimed = {
  id: string;
  template: string;
  params: Record<string, unknown>;
  language: string;
  tokens: string[];
  attempts: number;
};
type Result = { ok: boolean; error?: string; id?: string };

let db: PGlite;
let employer: { userId: string; companyId: string };
let finance: string;

const TOKEN = (n: number) => `ExponentPushToken[test-device-token-${n}]`;

const call = <T>(who: string, sql: string, params: unknown[] = [], aal: 'aal1' | 'aal2' = 'aal1') =>
  as(db, claims.user(who, aal), async (tx) => (await rows<{ r: T }>(tx, sql, params))[0]!.r, {
    commit: true,
  });
const service = <T>(sql: string, params: unknown[] = []) =>
  as(db, { role: 'service_role' }, async (tx) => (await rows<{ r: T }>(tx, sql, params))[0]!.r, {
    commit: true,
  });
const notes = async (user: string) =>
  (
    await db.query<Note>(
      `select type, params, link, read_at from public.notifications where user_id = $1 order by created_at, id`,
      [user],
    )
  ).rows;
const pushes = async (user: string) =>
  (
    await db.query<Push>(
      `select template, params, dedupe_key from public.notification_outbox
       where recipient_user_id = $1 and channel = 'push' order by created_at, id`,
      [user],
    )
  ).rows;
const setStatus = async (app: string, status: string, correction = false) => {
  await db.query(`select set_config('samarth.actor_kind', 'employer', false)`);
  if (correction) {
    await db.query(`select set_config('samarth.is_correction', 'on', false)`);
    await db.query(`select set_config('samarth.note', 'Wrong button', false)`);
  }
  await db.query(`update public.applications set status = $2 where id = $1`, [app, status]);
  await db.query(
    `select set_config('samarth.actor_kind', '', false), set_config('samarth.is_correction', '', false),
            set_config('samarth.note', '', false)`,
  );
};
const setting = (key: string, value: string) =>
  db.query(`update public.app_settings set value = $2::jsonb where key = $1`, [key, value]);

beforeAll(async () => {
  db = await bootDatabase();
  employer = await makeEmployer(db);
  finance = await makeAdmin(db, 'finance');
});
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.query(`delete from public.notification_outbox where channel = 'push'`);
  await setting('rewards.hold_days', '7');
  await setting('rewards.burst_limit', '50');
  await setting('rewards.cluster_limit', '50');
});

describe('application notifications', () => {
  it('submitted and each employer status change notify the candidate, with the job title only', async () => {
    const cand = await makeCompleteCandidate(db);
    const job = await makeJob(db, employer, { activate: true, title: 'Delivery partner' });
    const app = await makeApplication(db, job, cand);
    for (const s of ['shortlisted', 'contacted', 'interview_scheduled', 'selected'])
      await setStatus(app, s);

    const n = await notes(cand);
    expect(n.map((x) => x.type)).toEqual([
      'application_submitted',
      'application_shortlisted',
      'application_contacted',
      'application_interview_scheduled',
      'application_selected',
    ]);
    for (const x of n) {
      expect(x.params).toEqual({ application_id: app, job: 'Delivery partner' });
      expect(x.link).toBe(`/application/${app}`);
    }
    const p = await pushes(cand);
    expect(p).toHaveLength(5);
    // Push data: the notification id, an in-app link and the job title; never profile data.
    expect(Object.keys(p[1]!.params).sort()).toEqual([
      'application_id',
      'job',
      'link',
      'notification_id',
    ]);
    expect(JSON.stringify(p)).not.toContain('Test Candidate');
  });

  it('rejection and corrections notify; a rescheduled interview notifies again', async () => {
    const cand = await makeCompleteCandidate(db);
    const job = await makeJob(db, employer, { activate: true });
    const a1 = await makeApplication(db, job, cand);
    await setStatus(a1, 'rejected');
    await setStatus(a1, 'shortlisted', true);
    const job2 = await makeJob(db, employer, { activate: true });
    const a2 = await makeApplication(db, job2, cand);
    await setStatus(a2, 'interview_scheduled');
    await db.query(`select set_config('samarth.status_change', 'on', false)`);
    await setStatus(a2, 'interview_scheduled');
    await db.query(`select set_config('samarth.status_change', '', false)`);

    expect((await notes(cand)).map((x) => x.type)).toEqual([
      'application_submitted',
      'application_rejected',
      'application_updated',
      'application_submitted',
      'application_interview_scheduled',
      'application_interview_scheduled',
    ]);
    const events = await db.query<{ n: number }>(
      `select count(*)::int n from public.analytics_events where event = 'application_status_changed' and app = 'server'`,
    );
    expect(events.rows[0]!.n).toBeGreaterThanOrEqual(4);
  });

  it('turning off application pushes keeps the inbox entry but queues no push', async () => {
    const cand = await makeCompleteCandidate(db);
    await call(
      cand,
      `update public.notification_preferences set push_application_updates = false where user_id = $1 returning true r`,
      [cand],
    );
    const job = await makeJob(db, employer, { activate: true });
    await setStatus(await makeApplication(db, job, cand), 'shortlisted');
    expect((await notes(cand)).map((x) => x.type)).toEqual([
      'application_submitted',
      'application_shortlisted',
    ]);
    expect(await pushes(cand)).toEqual([]);
  });
});

describe('rewards notifications', () => {
  it('referral registered, eligible, reward unlocked and payout approved / paid', async () => {
    const ref = await makeCompleteCandidate(db);
    const code = (await db.query<{ c: string }>(`select app.ensure_referral_code($1) c`, [ref]))
      .rows[0]!.c;
    for (let i = 0; i < 5; i++) {
      const friend = await makeCandidate(db);
      expect(
        (await call<Result>(friend, `select public.apply_referral_code($1) r`, [code])).ok,
      ).toBe(true);
      await fillRequiredProfile(db, friend);
      await db.query(
        `update public.candidate_profiles set completed_at = now() where user_id = $1`,
        [friend],
      );
    }
    await setting('rewards.hold_days', '0');
    await call(ref, `select public.my_rewards() r`); // unlocks the block
    const req = await call<Result>(ref, `select public.request_payout('asha@okaxis') r`);
    await call(finance, `select public.admin_review_payout($1, true) r`, [req.id], 'aal2');
    await call(finance, `select public.admin_mark_payout_paid($1, 'UTR1') r`, [req.id], 'aal2');

    const n = await notes(ref);
    const types = n.map((x) => x.type);
    expect(types.filter((t) => t === 'referral_registered')).toHaveLength(5);
    expect(types.filter((t) => t === 'referral_eligible')).toHaveLength(5);
    expect(types.filter((t) => t === 'reward_unlocked')).toHaveLength(1);
    expect(types.slice(-2)).toEqual(['payout_approved', 'payout_paid']);
    expect(n.find((x) => x.type === 'reward_unlocked')!.params).toEqual({ amount: 100 });
    // Nothing identifies the friends or the UPI ID.
    expect(JSON.stringify(n)).not.toMatch(/Test Candidate|okaxis/);
    expect(n.every((x) => x.link === '/rewards')).toBe(true);
    const events = await db.query<{ event: string }>(
      `select distinct event from public.analytics_events where app = 'server' order by 1`,
    );
    expect(events.rows.map((r) => r.event)).toEqual(
      expect.arrayContaining([
        'payout_requested',
        'referral_qualified',
        'referral_registered',
        'referral_reward_unlocked',
      ]),
    );
  });

  it('a rejected payout notifies the candidate', async () => {
    const ref = await makeCompleteCandidate(db);
    await db.query(
      `insert into public.reward_ledger (user_id, entry_type, amount, block_no) values ($1, 'block_unlocked', 100, 1)`,
      [ref],
    );
    const req = await call<Result>(ref, `select public.request_payout('asha@okaxis') r`);
    await call(
      finance,
      `select public.admin_review_payout($1, false, 'Name mismatch') r`,
      [req.id],
      'aal2',
    );
    expect((await notes(ref)).map((x) => x.type)).toEqual(['reward_unlocked', 'payout_rejected']);
  });
});

describe('job alerts', () => {
  it('one alert a day for new open jobs in the preferred categories, not already applied to', async () => {
    const cand = await makeCompleteCandidate(db);
    const cat = await categoryId(db);
    const other = (
      await db.query<{ id: string }>(
        `select id from public.job_categories where id <> $1 and is_active order by sort_order limit 1`,
        [cat],
      )
    ).rows[0]!.id;
    const job = async (category: string) => {
      const id = await makeJob(db, employer, { activate: true });
      await db.query(
        `update public.jobs set category_id = $2, sector_id = (select sector_id from public.job_categories where id = $2) where id = $1`,
        [id, category],
      );
      return id;
    };
    await job(cat);
    await job(cat);
    const applied = await job(cat);
    await job(other);
    await makeApplication(db, applied, cand);

    await db.query(`select app.send_job_alerts()`);
    await db.query(`select app.send_job_alerts()`);
    const alerts = (await notes(cand)).filter((x) => x.type === 'job_alert');
    expect(alerts).toEqual([
      { type: 'job_alert', params: { count: 2 }, link: '/jobs', read_at: null },
    ]);

    // Off: no alert at all (job alerts are opt-out, not only push).
    const quiet = await makeCompleteCandidate(db);
    await db.query(
      `update public.notification_preferences set push_job_alerts = false where user_id = $1`,
      [quiet],
    );
    await db.query(`select app.send_job_alerts()`);
    expect(await notes(quiet)).toEqual([]);
  });
});

describe('inbox access', () => {
  it('candidates read and mark only their own notifications; clients never see the outbox', async () => {
    const a = await makeCompleteCandidate(db);
    const b = await makeCompleteCandidate(db);
    const job = await makeJob(db, employer, { activate: true });
    await makeApplication(db, job, a);
    await as(db, claims.user(b), async (tx) => {
      expect(await rows(tx, `select * from public.notifications where user_id = $1`, [a])).toEqual(
        [],
      );
      await tx.query(`update public.notifications set read_at = now() where user_id = $1`, [a]);
      await fails(tx, `select * from public.notification_outbox`, [], /permission denied/);
      await fails(tx, `select public.claim_push_outbox(10)`, [], /permission denied/);
      await fails(tx, `select public.complete_push_outbox('[]')`, [], /permission denied/);
    });
    expect((await notes(a))[0]!.read_at).toBeNull();
    await as(
      db,
      claims.user(a),
      async (tx) => {
        await tx.query(`update public.notifications set read_at = now() where read_at is null`);
      },
      { commit: true },
    );
    expect((await notes(a))[0]!.read_at).not.toBeNull();
  });
});

describe('devices and dispatch', () => {
  it('registers a token, moves a shared phone to the new user and unregisters on sign-out', async () => {
    const a = await makeCompleteCandidate(db);
    const b = await makeCompleteCandidate(db);
    expect(
      await call<Result>(a, `select public.register_push_token($1, '0.1.0') r`, [TOKEN(1)]),
    ).toEqual({
      ok: true,
    });
    expect(await call<Result>(a, `select public.register_push_token('not-a-token') r`)).toEqual({
      ok: false,
      error: 'invalid_request',
    });
    expect(await call<Result>(b, `select public.register_push_token($1) r`, [TOKEN(1)])).toEqual({
      ok: true,
    });
    const owner = await db.query<{ user_id: string }>(
      `select user_id from public.device_tokens where expo_push_token = $1 and disabled_at is null`,
      [TOKEN(1)],
    );
    expect(owner.rows).toEqual([{ user_id: b }]);

    // a cannot unregister b's phone; b can.
    await call(a, `select public.unregister_push_token($1) r`, [TOKEN(1)]);
    expect(
      (
        await db.query(
          `select 1 from public.device_tokens where expo_push_token = $1 and disabled_at is null`,
          [TOKEN(1)],
        )
      ).rows,
    ).toHaveLength(1);
    await call(b, `select public.unregister_push_token($1) r`, [TOKEN(1)]);
    expect(
      (
        await db.query(
          `select 1 from public.device_tokens where expo_push_token = $1 and disabled_at is null`,
          [TOKEN(1)],
        )
      ).rows,
    ).toHaveLength(0);
  });

  it('keeps at most the configured number of active devices', async () => {
    await setting('notifications.max_devices', '2');
    const a = await makeCompleteCandidate(db);
    for (const n of [11, 12, 13])
      await call(a, `select public.register_push_token($1) r`, [TOKEN(n)]);
    const active = await db.query(
      `select expo_push_token from public.device_tokens where user_id = $1 and disabled_at is null`,
      [a],
    );
    expect(active.rows).toHaveLength(2);
    await setting('notifications.max_devices', '5');
  });

  it('the dispatcher claims each push once, retries with backoff and disables dead tokens', async () => {
    const cand = await makeCompleteCandidate(db);
    await db.query(`update public.profiles set preferred_language = 'te' where user_id = $1`, [
      cand,
    ]);
    await call(cand, `select public.register_push_token($1) r`, [TOKEN(21)]);
    await call(cand, `select public.register_push_token($1) r`, [TOKEN(22)]);
    const job = await makeJob(db, employer, { activate: true });
    await setStatus(await makeApplication(db, job, cand), 'shortlisted');

    const first = await service<Claimed[]>(`select public.claim_push_outbox(50) r`);
    expect(first).toHaveLength(2);
    expect(first[0]).toMatchObject({
      template: 'application_submitted',
      language: 'te',
      attempts: 1,
    });
    expect(first[0]!.tokens.sort()).toEqual([TOKEN(21), TOKEN(22)]);
    // Leased: a second run in parallel gets nothing.
    expect(await service<Claimed[]>(`select public.claim_push_outbox(50) r`)).toEqual([]);

    await service(`select public.complete_push_outbox($1::jsonb) is null r`, [
      JSON.stringify([
        { id: first[0]!.id, status: 'sent', invalid_tokens: [TOKEN(22)] },
        { id: first[1]!.id, status: 'failed', retry: true, error: 'HTTP 503' },
      ]),
    ]);
    const out = await db.query<{
      status: string;
      attempts: number;
      last_error: string | null;
      due: boolean;
    }>(
      `select status, attempts, last_error, next_attempt_at > now() due from public.notification_outbox
       where id = any ($1::uuid[]) order by template`,
      [[first[0]!.id, first[1]!.id]],
    );
    expect(out.rows).toEqual([
      { status: 'queued', attempts: 1, last_error: 'HTTP 503', due: true },
      { status: 'sent', attempts: 1, last_error: null, due: true },
    ]);
    const tokens = await db.query(
      `select expo_push_token from public.device_tokens where user_id = $1 and disabled_at is null`,
      [cand],
    );
    expect(tokens.rows).toEqual([{ expo_push_token: TOKEN(21) }]);

    // At the attempt limit a failure is final.
    await db.query(`update public.notification_outbox set attempts = 5 where id = $1`, [
      first[1]!.id,
    ]);
    await service(`select public.complete_push_outbox($1::jsonb) is null r`, [
      JSON.stringify([{ id: first[1]!.id, status: 'failed', retry: true, error: 'HTTP 503' }]),
    ]);
    const final = await db.query(`select status from public.notification_outbox where id = $1`, [
      first[1]!.id,
    ]);
    expect(final.rows).toEqual([{ status: 'failed' }]);
  });
});
