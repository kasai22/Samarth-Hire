// Employee S3: home_feed (brief §5, D-73): transparent rule-based recommendations, recent, near you,
// featured, popular categories and the rewards banner values; gated like the rest of the marketplace.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rows } from '../src/harness';
import {
  categoryId,
  claims,
  localityId,
  makeApplication,
  makeCandidate,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
} from '../src/fixtures';

type Card = { id: string; score?: number; reasons?: string[] };
type Feed = {
  total_jobs: number;
  recommended: Card[];
  near: Card[];
  recent: Card[];
  featured: Card[];
  categories: { id: string; jobs: number }[];
  rewards: { code: string | null; amount_per_referral: number; block_size: number };
};

let db: PGlite;
let cand: string;
let pref: string;
let other: string;
const jobs = {} as Record<
  | 'match'
  | 'areaOnly'
  | 'elsewhere'
  | 'needsDegree'
  | 'needsExperience'
  | 'applied'
  | 'featured'
  | 'old',
  string
>;

const feed = (who = cand) =>
  as(
    db,
    claims.user(who),
    async (tx) => (await rows<{ r: Feed }>(tx, `select public.home_feed() r`))[0]!.r,
  );
const ids = (cards: Card[]) => cards.map((c) => c.id);

beforeAll(async () => {
  db = await bootDatabase();
  const employer = await makeEmployer(db);
  cand = await makeCompleteCandidate(db);
  await db.query(
    `update public.candidate_profiles set skill_codes = '{cash_handling}' where user_id = $1`,
    [cand],
  );
  pref = await categoryId(db);
  other = (
    await db.query<{ id: string }>(
      `select id from public.job_categories where is_active and id <> $1 order by sort_order limit 1`,
      [pref],
    )
  ).rows[0]!.id;
  const home = await localityId(db, 'Gajuwaka');
  const away = await localityId(db, 'MVP Colony');
  const job = async (title: string, set: string, params: unknown[]) => {
    const id = await makeJob(db, employer, { activate: true, title });
    // $2 is always the category; a job's category must sit in its sector.
    await db.query(
      `update public.jobs set ${set}, sector_id = (select sector_id from public.job_categories where id = $2)
       where id = $1`,
      [id, ...params],
    );
    return id;
  };

  jobs.match = await job(
    'Cashier near home',
    `category_id = $2, locality_id = $3, skill_codes = '{cash_handling}'`,
    [pref, home],
  );
  jobs.areaOnly = await job('Cook near home', `category_id = $2, locality_id = $3`, [other, home]);
  jobs.elsewhere = await job('Cook far away', `category_id = $2, locality_id = $3`, [other, away]);
  jobs.needsDegree = await job(
    'Office assistant',
    `category_id = $2, locality_id = $3, education_min_code = 'graduate'`,
    [pref, home],
  );
  jobs.needsExperience = await job(
    'Senior cashier',
    `category_id = $2, locality_id = $3, experience_code = 'y3_plus'`,
    [pref, home],
  );
  jobs.applied = await job('Applied cashier', `category_id = $2, locality_id = $3`, [pref, home]);
  jobs.featured = await job(
    'Featured cook',
    `category_id = $2, locality_id = $3, featured_until = now() + interval '3 days'`,
    [other, away],
  );
  jobs.old = await job(
    'Old listing',
    `category_id = $2, locality_id = $3, published_at = now() - interval '10 days'`,
    [other, away],
  );
  await makeApplication(db, jobs.applied, cand);
});
afterAll(async () => {
  await db?.close();
});

describe('home_feed', () => {
  it('recommends by category and area, best match first, with the reasons shown to the candidate', async () => {
    const f = await feed();
    expect(ids(f.recommended)).toEqual([jobs.match, jobs.areaOnly]);
    const [best, second] = f.recommended as [Card, Card];
    expect(best.reasons).toEqual(['category', 'area', 'skills']);
    expect(second.reasons).toEqual(['area']);
    expect(best.score).toBeGreaterThan(second.score!);
  });

  it('leaves out jobs the candidate does not qualify for, has applied to, or that match neither category nor area', async () => {
    const r = ids((await feed()).recommended);
    for (const id of [
      jobs.needsDegree,
      jobs.needsExperience,
      jobs.applied,
      jobs.elsewhere,
      jobs.featured,
    ]) {
      expect(r).not.toContain(id);
    }
  });

  it('near you, recent, featured and popular categories come from live jobs', async () => {
    const f = await feed();
    expect(ids(f.near)).not.toContain(jobs.elsewhere);
    expect(ids(f.near)).toContain(jobs.areaOnly);
    expect(ids(f.recent)).not.toContain(jobs.old);
    expect(ids(f.featured)).toEqual([jobs.featured]);
    expect(f.total_jobs).toBe(8);
    const counts = Object.fromEntries(f.categories.map((c) => [c.id, c.jobs]));
    expect(counts).toEqual({ [pref]: 4, [other]: 4 });
    expect(f.rewards).toEqual({ code: null, amount_per_referral: 20, block_size: 5 });
  });

  it('uses the configured weights', async () => {
    const before = (await feed()).recommended.find((c) => c.id === jobs.areaOnly)!.score!;
    await db.query(
      `update public.app_settings set value = jsonb_set(value, '{area}', '70') where key = 'home.recommendation_weights'`,
    );
    try {
      const after = (await feed()).recommended.find((c) => c.id === jobs.areaOnly)!.score!;
      expect(after - before).toBe(40);
    } finally {
      await db.query(
        `update public.app_settings set value = jsonb_set(value, '{area}', '30') where key = 'home.recommendation_weights'`,
      );
    }
  });

  it('is gated: incomplete candidates and employers are refused', async () => {
    const incomplete = await makeCandidate(db);
    await as(db, claims.user(incomplete), (tx) =>
      fails(tx, `select public.home_feed()`, [], /profile_incomplete/),
    );
    const employer = await makeEmployer(db);
    await as(db, claims.user(employer.userId), (tx) =>
      fails(tx, `select public.home_feed()`, [], /not_a_candidate/),
    );
    await as(db, claims.anon, (tx) =>
      fails(tx, `select public.home_feed()`, [], /permission denied/),
    );
  });
});
