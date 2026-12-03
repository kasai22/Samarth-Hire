// Employee S2: editing a completed profile and the account deletion request (EMP-020, D-45).
// All accounts are synthetic.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rows } from '../src/harness';
import { claims, localityId, makeCompleteCandidate, makeEmployer } from '../src/fixtures';

let db: PGlite;

beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

type DeletionResult = { ok: boolean; error?: string; id?: string; existing?: boolean };

const requestDeletion = (id: string, reason: string | null = null) =>
  as(
    db,
    claims.user(id),
    async (tx) =>
      (
        await rows<{ r: DeletionResult }>(tx, `select public.request_account_deletion($1) r`, [
          reason,
        ])
      )[0]!.r,
    { commit: true },
  );

describe('editing a completed profile', () => {
  it('stays complete after editing sections, and the step is not rewound', async () => {
    const id = await makeCompleteCandidate(db);
    const other = await localityId(db, 'MVP Colony');
    const s = await as(db, claims.user(id), async (tx) => {
      await tx.query(
        `update public.candidate_profiles set full_name = 'Renamed', locality_id = $1,
           expected_salary_min = 12000, expected_salary_max = 15000, salary_period = 'month'
         where user_id = auth.uid()`,
        [other],
      );
      return (
        await rows<{ s: { complete: boolean; onboarding_step: string } }>(
          tx,
          `select public.my_profile_status() s`,
        )
      )[0]!.s;
    });
    expect(s).toMatchObject({ complete: true, onboarding_step: 'done' });
  });

  it('clearing a required field closes the marketplace again (server-side gate)', async () => {
    const id = await makeCompleteCandidate(db);
    const r = await as(db, claims.user(id), async (tx) => {
      await tx.query(
        `update public.candidate_profiles set education_code = null where user_id = auth.uid()`,
      );
      const s = await rows<{ s: { complete: boolean; missing: string[] } }>(
        tx,
        `select public.my_profile_status() s`,
      );
      const browse = await rows<{ b: boolean }>(tx, `select app.can_browse_jobs() b`);
      return { status: s[0]!.s, browse: browse[0]!.b };
    });
    expect(r.status.complete).toBe(false);
    expect(r.status.missing).toContain('education');
    expect(r.browse).toBe(false);
  });
});

describe('account deletion request (D-45)', () => {
  it('creates one open request, visible to the candidate, and audits it without the reason', async () => {
    const id = await makeCompleteCandidate(db);
    const first = await requestDeletion(id, '  I found a job  ');
    expect(first).toMatchObject({ ok: true, existing: false });

    const again = await requestDeletion(id);
    expect(again).toMatchObject({ ok: true, existing: true, id: first.id });

    const own = await as(db, claims.user(id), (tx) =>
      rows<{ type: string; status: string; notes: string }>(
        tx,
        `select type, status, notes from public.data_requests`,
      ),
    );
    expect(own).toEqual([{ type: 'deletion', status: 'open', notes: 'I found a job' }]);

    const audit = await db.query<{ after: unknown }>(
      `select after from audit.audit_log where action = 'data_request.created' and target_id = $1`,
      [first.id],
    );
    expect(audit.rows).toEqual([{ after: { type: 'deletion' } }]);
  });

  it('leaves the account active until an admin handles it', async () => {
    const id = await makeCompleteCandidate(db);
    await requestDeletion(id);
    const r = await db.query<{ account_status: string }>(
      `select account_status from public.profiles where user_id = $1`,
      [id],
    );
    expect(r.rows[0]!.account_status).toBe('active');
  });

  it('other candidates cannot see the request', async () => {
    const a = await makeCompleteCandidate(db);
    const b = await makeCompleteCandidate(db);
    await requestDeletion(a);
    const seen = await as(db, claims.user(b), (tx) =>
      rows(tx, `select id from public.data_requests where user_id = $1`, [a]),
    );
    expect(seen).toEqual([]);
  });

  it('only candidates can call it, and clients cannot insert requests directly', async () => {
    const employer = await makeEmployer(db);
    await as(db, claims.user(employer.userId), async (tx) => {
      await fails(tx, `select public.request_account_deletion(null)`, [], /not_a_candidate/);
    });
    await as(db, claims.anon, async (tx) => {
      await fails(tx, `select public.request_account_deletion(null)`, [], /permission denied/);
    });
    const id = await makeCompleteCandidate(db);
    await as(db, claims.user(id), async (tx) => {
      await fails(
        tx,
        `insert into public.data_requests (user_id, type) values (auth.uid(), 'deletion')`,
        [],
        /permission denied/,
      );
    });
  });
});
