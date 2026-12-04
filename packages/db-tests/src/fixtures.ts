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

/** Creates the single Admin role's account (D-109); the role comes from server-set app_metadata. */
export async function makeAdmin(db: PGlite): Promise<string> {
  const n = next();
  return createAuthUser(db, {
    email: `admin${n}@example.test`,
    appMeta: { role: 'admin' },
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

export async function categoryId(db: PGlite, slug?: string): Promise<string> {
  const r = await db.query<{ id: string }>(
    slug
      ? `select id from public.job_categories where slug = $1`
      : `select id from public.job_categories where is_active order by sort_order limit 1`,
    slug ? [slug] : [],
  );
  return r.rows[0]!.id;
}

/** Fills every required profile field (D-65) without finishing onboarding. */
export async function fillRequiredProfile(db: PGlite, userId: string): Promise<void> {
  await db.query(
    `update public.candidate_profiles set full_name = 'Test Candidate', locality_id = $2,
       education_code = 'class_10', experience_code = 'fresher', availability_code = 'immediately'
     where user_id = $1`,
    [userId, await localityId(db)],
  );
  await db.query(
    `insert into public.candidate_preferred_categories (candidate_id, category_id) values ($1, $2)`,
    [userId, await categoryId(db)],
  );
  await db.query(
    `insert into public.consents (user_id, purpose, version, granted) values ($1, 'age_18_plus', 'v1', true)`,
    [userId],
  );
}

/** A candidate who has finished onboarding and can use the marketplace. */
export async function makeCompleteCandidate(db: PGlite): Promise<string> {
  const id = await makeCandidate(db);
  await fillRequiredProfile(db, id);
  await db.query(
    `update public.candidate_profiles set completed_at = now(), onboarding_step = 'done' where user_id = $1`,
    [id],
  );
  return id;
}

/** Adds another employer login to a company with the given team role (as trusted server code would). */
export async function addMember(
  db: PGlite,
  companyId: string,
  role: 'owner' | 'hr_admin' | 'recruiter' | 'hiring_manager',
  opts: { status?: 'active' | 'deactivated' } = {},
): Promise<string> {
  const n = next();
  const userId = await createAuthUser(db, { email: `member${n}@example.test` });
  await db.query(
    `insert into public.company_members (company_id, user_id, member_role, status) values ($1, $2, $3, $4)`,
    [companyId, userId, role, opts.status ?? 'active'],
  );
  return userId;
}

/** A valid company payload for public.save_company_profile. */
export async function companyPayload(
  db: PGlite,
  over: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return {
    name: 'Coastal Logistics',
    legal_name: 'Coastal Logistics Private Limited',
    sector_id: await sectorId(db),
    description: 'Warehousing and last-mile delivery in Visakhapatnam.',
    website: 'https://coastal.example.test',
    address_line: 'Plot 4, Industrial Estate',
    locality_id: await localityId(db),
    pincode: '530026',
    contact_person: 'Test Contact',
    contact_email: 'hr@coastal.example.test',
    contact_phone: '+919999900009',
    registration_type: 'udyam',
    registration_number: 'UDYAM-AP-00-0000000',
    gstin: null,
    ...over,
  };
}

/** A complete, publishable save_job payload (snake_case), deadline in 20 days. */
export async function jobPayload(
  db: PGlite,
  over: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const sector = await sectorId(db);
  const cat = await db.query<{ id: string }>(
    `select id from public.job_categories where sector_id = $1 and is_active order by sort_order limit 1`,
    [sector],
  );
  const exp = await db.query<{ code: string }>(
    `select code from public.taxonomy_options where kind = 'experience_band' and is_active order by sort_order limit 1`,
  );
  const deadline = new Date(Date.now() + 5.5 * 3600_000 + 20 * 86400_000)
    .toISOString()
    .slice(0, 10);
  return {
    title: 'Warehouse picker',
    sector_id: sector,
    category_id: cat.rows[0]!.id,
    description: 'Pick and pack orders in our Gajuwaka warehouse. Training provided on day one.',
    vacancies: 2,
    employment_type_code: 'full_time',
    salary_disclosed: true,
    salary_min: 12000,
    salary_max: 15000,
    salary_period: 'month',
    locality_id: await localityId(db),
    education_min_code: 'class_10',
    experience_code: exp.rows[0]!.code,
    shift_codes: ['day'],
    application_deadline: deadline,
    no_candidate_fees_confirmed: true,
    ...over,
  };
}
