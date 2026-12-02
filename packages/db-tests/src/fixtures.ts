// Synthetic test fixtures. All names, numbers and emails are fictitious (+91 99999 test range,
// example.test domain). Created as the database owner, i.e. the way trusted server code would.
import type { PGlite } from '@electric-sql/pglite';
import { createAuthUser } from './harness';

let seq = 0;
const next = () => ++seq;

export async function localityId(db: PGlite, name = 'Gajuwaka'): Promise<string> {
  const r = await db.query<{ id: string }>(`select id from public.localities where name_en = $1`, [
    name,
  ]);
  return r.rows[0]!.id;
}

export async function sectorId(db: PGlite, slug = 'logistics'): Promise<string> {
  const r = await db.query<{ id: string }>(`select id from public.sectors where slug = $1`, [slug]);
  return r.rows[0]!.id;
}

export async function makeCandidate(db: PGlite): Promise<string> {
  const n = next();
  return createAuthUser(db, { phone: `9199999${String(10000 + n).slice(-5)}` });
}

export async function makeEmployer(db: PGlite): Promise<{ userId: string; companyId: string }> {
  const n = next();
  const userId = await createAuthUser(db, { email: `employer${n}@example.test` });
  const r = await db.query<{ id: string }>(
    `insert into public.companies (name, sector_id, contact_person, contact_email, contact_phone, address_line, locality_id, pincode, created_by)
     values ($1, $2, 'Test Contact', $3, '+919999900009', 'Test address', $4, '530026', $5) returning id`,
    [
      `Test Company ${n}`,
      await sectorId(db),
      `employer${n}@example.test`,
      await localityId(db),
      userId,
    ],
  );
  return { userId, companyId: r.rows[0]!.id };
}

export async function makeAdmin(db: PGlite, adminRole = 'super_admin'): Promise<string> {
  const n = next();
  return createAuthUser(db, {
    email: `admin${n}@example.test`,
    appMeta: { role: 'admin', admin_role: adminRole },
  });
}

/** Creates a draft job; pass `activate` to publish it through the system transitions. */
export async function makeJob(
  db: PGlite,
  employer: { userId: string; companyId: string },
  opts: { activate?: boolean; title?: string } = {},
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.jobs (company_id, title, sector_id, description, locality_id, salary_min, salary_max, salary_period,
       employment_type_code, shift_codes, no_candidate_fees_confirmed, created_by)
     values ($1, $2, $3, 'Synthetic job for tests', $4, 12000, 15000, 'month', 'full_time', '{day}', true, $5)
     returning id`,
    [
      employer.companyId,
      opts.title ?? 'Warehouse helper',
      await sectorId(db),
      await localityId(db),
      employer.userId,
    ],
  );
  const id = r.rows[0]!.id;
  if (opts.activate) {
    await db.query(`update public.jobs set status = 'payment_pending' where id = $1`, [id]);
    await db.query(
      `update public.jobs set status = 'active', published_at = now(), expires_at = now() + interval '30 days' where id = $1`,
      [id],
    );
  }
  return id;
}

export async function makeApplication(
  db: PGlite,
  jobId: string,
  candidateId: string,
): Promise<string> {
  const r = await db.query<{ id: string }>(
    `insert into public.applications (job_id, company_id, candidate_id, profile_snapshot, idempotency_key)
     values ($1, (select company_id from public.jobs where id = $1), $2, '{"full_name":"Test Candidate"}', gen_random_uuid())
     returning id`,
    [jobId, candidateId],
  );
  return r.rows[0]!.id;
}

export const claims = {
  user: (sub: string, aal: 'aal1' | 'aal2' = 'aal1') => ({
    sub,
    role: 'authenticated' as const,
    aal,
  }),
  anon: { role: 'anon' as const },
};
