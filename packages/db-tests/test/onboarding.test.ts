// Employee S1: profile-completion gate, onboarding RPCs, referral attribution, CV activation and
// analytics (D-65…D-68, EMPLOYEE_APP_GAP_ANALYSIS.md). All accounts are synthetic.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rows } from '../src/harness';
import {
  categoryId,
  claims,
  fillRequiredProfile,
  localityId,
  makeApplication,
  makeCandidate,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

let db: PGlite;
let job: string;
let employer: { userId: string; companyId: string };

beforeAll(async () => {
  db = await bootDatabase();
  employer = await makeEmployer(db);
  job = await makeJob(db, employer, { activate: true, title: 'Ward assistant' });
});
afterAll(async () => {
  await db?.close();
});

const referral = async (id: string, code: string) =>
  as(
    db,
    claims.user(id),
    async (tx) =>
      (
        await rows<{ r: { ok: boolean; error?: string; referrer_first_name?: string } }>(
          tx,
          `select public.apply_referral_code($1) r`,
          [code],
        )
      )[0]!.r,
    { commit: true },
  );

const status = async (id: string) =>
  as(db, claims.user(id), async (tx) => {
    const r = await rows<{ s: { complete: boolean; missing: string[]; onboarding_step: string } }>(
      tx,
      `select public.my_profile_status() s`,
    );
    return r[0]!.s;
  });

describe('marketplace gate (D-65)', () => {
  it('anon has no access to jobs at all', async () => {
    await as(db, claims.anon, async (tx) => {
      await fails(tx, `select * from public.public_jobs`, [], /permission denied/);
    });
  });

  it('a signed-in candidate with an incomplete profile sees no jobs', async () => {
    const c = await makeCandidate(db);
    await as(db, claims.user(c), async (tx) => {
      expect(await rows(tx, `select id from public.public_jobs`)).toEqual([]);
    });
  });

  it('a candidate with all fields but unfinished onboarding still sees no jobs', async () => {
    const c = await makeCandidate(db);
    await fillRequiredProfile(db, c);
    await as(db, claims.user(c), async (tx) => {
      expect(await rows(tx, `select id from public.public_jobs`)).toEqual([]);
    });
  });

  it('a completed candidate sees active jobs', async () => {
    const c = await makeCompleteCandidate(db);
    await as(db, claims.user(c), async (tx) => {
      const ids = (await rows<{ id: string }>(tx, `select id from public.public_jobs`)).map(
        (r) => r.id,
      );
      expect(ids).toContain(job);
    });
  });

  it('clearing a required field after completion closes the gate again', async () => {
    const c = await makeCompleteCandidate(db);
    await as(
      db,
      claims.user(c),
      async (tx) => {
        await tx.query(
          `update public.candidate_profiles set education_code = null where user_id = $1`,
          [c],
        );
      },
      { commit: true },
    );
    const s = await status(c);
    expect(s.complete).toBe(false);
    expect(s.missing).toEqual(['education']);
    await as(db, claims.user(c), async (tx) => {
      expect(await rows(tx, `select id from public.public_jobs`)).toEqual([]);
    });
  });

  it('the required-field list is configurable', async () => {
    const c = await makeCandidate(db);
    expect((await status(c)).missing).toEqual([
      'full_name',
      'locality',
      'education',
      'preferred_category',
      'experience',
      'availability',
      'age_confirmation',
    ]);
    await db.query(
      `update public.app_settings set value = '["full_name"]' where key = 'profile.required_fields'`,
    );
    try {
      expect((await status(c)).missing).toEqual(['full_name']);
    } finally {
      await db.query(
        `update public.app_settings set value = '["full_name","locality","education","preferred_category","experience","availability","age_confirmation"]'
         where key = 'profile.required_fields'`,
      );
    }
  });

  it('employers cannot use candidate onboarding RPCs', async () => {
    await as(db, claims.user(employer.userId), async (tx) => {
      await fails(tx, `select public.my_profile_status()`, [], /not_a_candidate/);
      await fails(tx, `select public.complete_onboarding()`, [], /not_a_candidate/);
      await fails(tx, `select public.apply_referral_code('ABCDEFG')`, [], /not_a_candidate/);
    });
  });
});

describe('onboarding', () => {
  it('a candidate cannot mark themselves complete directly', async () => {
    const c = await makeCandidate(db);
    await as(db, claims.user(c), async (tx) => {
      await fails(
        tx,
        `update public.candidate_profiles set completed_at = now() where user_id = $1`,
        [c],
        /permission denied/,
      );
    });
  });

  it('complete_onboarding refuses an incomplete profile and names what is missing', async () => {
    const c = await makeCandidate(db);
    await as(db, claims.user(c), async (tx) => {
      await tx.query(
        `update public.candidate_profiles set full_name = 'Asha K' where user_id = $1`,
        [c],
      );
      await fails(tx, `select public.complete_onboarding()`, [], /profile_incomplete/);
    });
  });

  it('the full onboarding path through client grants and RPCs completes the profile', async () => {
    const c = await makeCandidate(db);
    const loc = await localityId(db);
    const cat = await categoryId(db);
    const r = await as(
      db,
      claims.user(c),
      async (tx) => {
        await tx.query(
          `update public.candidate_profiles set full_name = 'Ravi T', onboarding_step = 'location' where user_id = $1`,
          [c],
        );
        await tx.query(
          `update public.candidate_profiles set locality_id = $2, pincode = '530026', preferred_locality_ids = array[$2::uuid]
           where user_id = $1`,
          [c, loc],
        );
        await tx.query(
          `update public.candidate_profiles set education_code = 'iti', education_stream_code = 'iti_trade',
             institution_name = 'Govt ITI' where user_id = $1`,
          [c],
        );
        await tx.query(`select public.set_preferred_categories(array[$1::uuid])`, [cat]);
        await tx.query(
          `update public.candidate_profiles set employment_type_codes = '{full_time}', preferred_role = 'Electrician',
             experience_code = 'y1_3', experience_years = 2, previous_job_title = 'Helper', skill_codes = '{electrical}',
             availability_code = 'within_7_days', shift_codes = '{day}', expected_salary_min = 15000, salary_period = 'month'
           where user_id = $1`,
          [c],
        );
        await tx.query(`select public.confirm_age_18_plus(true)`);
        return (
          await rows<{ r: { complete: boolean; referral_code: string } }>(
            tx,
            `select public.complete_onboarding() r`,
          )
        )[0]!.r;
      },
      { commit: true },
    );
    expect(r.complete).toBe(true);
    expect(r.referral_code).toMatch(/^[A-HJ-NP-Z2-9]{7}$/);
    const s = await status(c);
    expect(s).toMatchObject({ complete: true, onboarding_step: 'done', missing: [] });
    // Idempotent: the same code comes back.
    const again = await as(
      db,
      claims.user(c),
      async (tx) =>
        (
          await rows<{ r: { referral_code: string } }>(tx, `select public.complete_onboarding() r`)
        )[0]!.r,
    );
    expect(again.referral_code).toBe(r.referral_code);
  });

  it('the 18+ confirmation is required, and a later withdrawal counts', async () => {
    const c = await makeCandidate(db);
    await fillRequiredProfile(db, c);
    expect((await status(c)).missing).toEqual([]);
    await as(db, claims.user(c), (tx) => tx.query(`select public.confirm_age_18_plus(false)`), {
      commit: true,
    });
    expect((await status(c)).missing).toEqual(['age_confirmation']);
  });

  it('choosing fresher clears previous-job fields', async () => {
    const c = await makeCandidate(db);
    await as(
      db,
      claims.user(c),
      (tx) =>
        tx.query(
          `update public.candidate_profiles set previous_job_title = 'Cook', experience_years = 3, experience_code = 'fresher'
           where user_id = $1`,
          [c],
        ),
      { commit: true },
    );
    const r = await db.query<{
      previous_job_title: string | null;
      experience_years: number | null;
    }>(
      `select previous_job_title, experience_years from public.candidate_profiles where user_id = $1`,
      [c],
    );
    expect(r.rows[0]).toEqual({ previous_job_title: null, experience_years: null });
  });

  it('rejects unknown codes and out-of-area preferred locations', async () => {
    const c = await makeCandidate(db);
    await as(db, claims.user(c), async (tx) => {
      await fails(
        tx,
        `update public.candidate_profiles set education_stream_code = 'astrology' where user_id = $1`,
        [c],
        /unknown education stream/,
      );
      await fails(
        tx,
        `update public.candidate_profiles set employment_type_codes = '{gig}' where user_id = $1`,
        [c],
        /unknown employment type/,
      );
      await fails(
        tx,
        `update public.candidate_profiles set preferred_locality_ids = array[gen_random_uuid()] where user_id = $1`,
        [c],
        /launch-city/,
      );
      await fails(
        tx,
        `update public.candidate_profiles set pincode = '012345' where user_id = $1`,
        [c],
        /check constraint/,
      );
    });
  });

  it('set_preferred_categories replaces the set and enforces limits', async () => {
    const c = await makeCandidate(db);
    const cats = (
      await db.query<{ id: string }>(
        `select id from public.job_categories order by sort_order limit 6`,
      )
    ).rows.map((r) => r.id);
    await as(db, claims.user(c), async (tx) => {
      await tx.query(`select public.set_preferred_categories($1::uuid[])`, [cats.slice(0, 3)]);
      await tx.query(`select public.set_preferred_categories($1::uuid[])`, [cats.slice(2, 4)]);
      const got = await rows<{ category_id: string }>(
        tx,
        `select category_id from public.candidate_preferred_categories order by category_id`,
      );
      expect(got.map((r) => r.category_id).sort()).toEqual(cats.slice(2, 4).sort());
      await fails(tx, `select public.set_preferred_categories($1::uuid[])`, [cats], /too_many/);
      await fails(
        tx,
        `select public.set_preferred_categories(array[gen_random_uuid()])`,
        [],
        /unknown_category/,
      );
    });
  });
});

describe('referral attribution (D-67)', () => {
  let referrer: string;
  let code: string;

  beforeAll(async () => {
    referrer = await makeCompleteCandidate(db);
    await db.query(
      `update public.candidate_profiles set full_name = 'Lakshmi Devi' where user_id = $1`,
      [referrer],
    );
    code = (await db.query<{ c: string }>(`select app.ensure_referral_code($1) c`, [referrer]))
      .rows[0]!.c;
  });

  it('a new candidate can apply a valid code once and sees the referrer first name only', async () => {
    const c = await makeCandidate(db);
    expect(await referral(c, ` ${code.toLowerCase()} `)).toEqual({
      ok: true,
      referrer_first_name: 'Lakshmi',
    });
    await as(db, claims.user(c), async (tx) => {
      const mine = await rows<{ referrer_id: string; status: string }>(
        tx,
        `select referrer_id, status::text from public.referral_attributions`,
      );
      expect(mine).toEqual([{ referrer_id: referrer, status: 'pending' }]);
    });
    expect(await referral(c, code)).toEqual({ ok: false, error: 'already_referred' });
  });

  it('rejects invalid codes, self-referral, completed users and old accounts', async () => {
    expect(await referral(referrer, code)).toEqual({ ok: false, error: 'referral_window_closed' });
    const fresh = await makeCandidate(db);
    expect(await referral(fresh, 'ZZZZZZZ')).toEqual({ ok: false, error: 'invalid_referral_code' });
    const old = await makeCandidate(db);
    await db.query(
      `update public.candidate_profiles set created_at = now() - interval '40 days' where user_id = $1`,
      [old],
    );
    expect(await referral(old, code)).toEqual({ ok: false, error: 'referral_window_closed' });
    // Self-referral: an incomplete user who somehow holds a code cannot use their own.
    const selfish = await makeCandidate(db);
    const own = (await db.query<{ c: string }>(`select app.ensure_referral_code($1) c`, [selfish]))
      .rows[0]!.c;
    expect(await referral(selfish, own)).toEqual({ ok: false, error: 'self_referral' });
  });

  it('a suspended referrer code is not valid', async () => {
    const r = await makeCompleteCandidate(db);
    const rc = (await db.query<{ c: string }>(`select app.ensure_referral_code($1) c`, [r]))
      .rows[0]!.c;
    await db.query(`update public.profiles set account_status = 'suspended' where user_id = $1`, [
      r,
    ]);
    const c = await makeCandidate(db);
    expect(await referral(c, rc)).toEqual({ ok: false, error: 'invalid_referral_code' });
  });

  it('referrers cannot read referee rows; nobody can write attributions or codes directly', async () => {
    await as(db, claims.user(referrer), async (tx) => {
      expect(await rows(tx, `select * from public.referral_attributions`)).toEqual([]);
      await fails(
        tx,
        `insert into public.referral_attributions (referee_id, referrer_id, code) values ($1, $1, 'X')`,
        [referrer],
        /permission denied/,
      );
      await fails(tx, `update public.referral_codes set code = 'AAAAAAA'`, [], /permission denied/);
      const own = await rows<{ code: string }>(tx, `select code from public.referral_codes`);
      expect(own).toEqual([{ code }]);
    });
  });

  it('failed referral attempts count towards the rate limit', async () => {
    const c = await makeCandidate(db);
    for (let i = 0; i < 10; i++) {
      expect((await referral(c, 'ZZZZZZZ')).error).toBe('invalid_referral_code');
    }
    expect(await referral(c, code)).toEqual({ ok: false, error: 'rate_limited' });
  });
});

describe('CV activation and retention (EMP-007, D-11)', () => {
  const upload = async (c: string, id: string) => {
    await db.query(
      `insert into public.candidate_files (id, candidate_id, storage_path, original_name, mime, size_bytes)
       values ($1, $2, $3, 'cv.pdf', 'application/pdf', 2048)`,
      [id, c, `${c}/${id}.pdf`],
    );
  };

  it('activates only after the object exists, and replaces the previous CV', async () => {
    const c = await makeCandidate(db);
    const [f1, f2] = [crypto.randomUUID(), crypto.randomUUID()];
    await upload(c, f1);
    await as(db, claims.user(c), async (tx) => {
      await fails(tx, `select public.activate_cv($1)`, [f1], /file_not_uploaded/);
    });
    await db.query(`insert into storage.objects (bucket_id, name) values ('candidate-files', $1)`, [
      `${c}/${f1}.pdf`,
    ]);
    await as(db, claims.user(c), (tx) => tx.query(`select public.activate_cv($1)`, [f1]), {
      commit: true,
    });
    await upload(c, f2);
    await db.query(`insert into storage.objects (bucket_id, name) values ('candidate-files', $1)`, [
      `${c}/${f2}.pdf`,
    ]);
    await as(db, claims.user(c), (tx) => tx.query(`select public.activate_cv($1)`, [f2]), {
      commit: true,
    });
    const r = await db.query<{ id: string; status: string }>(
      `select id, status::text from public.candidate_files where candidate_id = $1`,
      [c],
    );
    expect(Object.fromEntries(r.rows.map((x) => [x.id, x.status]))).toEqual({
      [f1]: 'replaced',
      [f2]: 'active',
    });
    const other = await makeCandidate(db);
    await as(db, claims.user(other), async (tx) => {
      await fails(tx, `select public.activate_cv($1)`, [f2], /file_not_found/);
    });
  });

  it('a CV sent with an application cannot be deleted from storage by its owner', async () => {
    const c = await makeCompleteCandidate(db);
    const f = crypto.randomUUID();
    await upload(c, f);
    const path = `${c}/${f}.pdf`;
    await db.query(`insert into storage.objects (bucket_id, name) values ('candidate-files', $1)`, [
      path,
    ]);
    await db.query(`update public.candidate_files set status = 'active' where id = $1`, [f]);
    const appId = await makeApplication(db, job, c);
    // Applications are immutable once submitted; set the CV reference the way the apply RPC would.
    await db.query(`alter table public.applications disable trigger applications_enforce`);
    await db.query(`update public.applications set cv_file_id = $2 where id = $1`, [appId, f]);
    await db.query(`alter table public.applications enable trigger applications_enforce`);
    await as(db, claims.user(c), async (tx) => {
      const del = await tx.query(`delete from storage.objects where name = $1`, [path]);
      expect(del.affectedRows ?? 0).toBe(0);
    });
    // An unreferenced CV can still be deleted.
    const g = crypto.randomUUID();
    await upload(c, g);
    await db.query(`insert into storage.objects (bucket_id, name) values ('candidate-files', $1)`, [
      `${c}/${g}.pdf`,
    ]);
    await as(db, claims.user(c), async (tx) => {
      const del = await tx.query(`delete from storage.objects where name = $1`, [`${c}/${g}.pdf`]);
      expect(del.affectedRows).toBe(1);
    });
  });
});

describe('analytics (brief §15)', () => {
  it('accepts allow-listed events, hashes the user and drops personal keys', async () => {
    const c = await makeCandidate(db);
    await as(
      db,
      claims.user(c),
      (tx) =>
        tx.query(`select public.track_event('otp_verified', $1::jsonb)`, [
          JSON.stringify({ step: 'otp', mobile: '+919999999999', full_name: 'x', language: 'te' }),
        ]),
      { commit: true },
    );
    const r = await db.query<{ user_ref: string; props: Record<string, unknown> }>(
      `select user_ref, props from public.analytics_events where event = 'otp_verified' order by id desc limit 1`,
    );
    expect(r.rows[0]!.props).toEqual({ step: 'otp', language: 'te' });
    expect(r.rows[0]!.user_ref).toMatch(/^[0-9a-f]{64}$/);
    expect(r.rows[0]!.user_ref).not.toContain(c);
  });

  it('anon can record onboarding_started; unknown events are refused; clients cannot read events', async () => {
    await as(db, claims.anon, async (tx) => {
      await tx.query(`select public.track_event('onboarding_started', '{}'::jsonb, 'device-abc')`);
      await fails(tx, `select public.track_event('steal_data')`, [], /unknown_event/);
      await fails(tx, `select * from public.analytics_events`, [], /permission denied/);
    });
  });
});
