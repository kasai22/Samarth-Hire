import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { bootDatabase, migrationFiles } from '../src/harness';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase();
});
afterAll(async () => {
  await db?.close();
});

describe('migrations and seed', () => {
  it('apply cleanly in order', () => {
    expect(migrationFiles().length).toBeGreaterThanOrEqual(10);
  });

  it('seed loads reference data', async () => {
    const r = await db.query<{ cities: number; cats: number; pkgs: number }>(
      `select (select count(*)::int from public.cities where is_launch_city) cities,
              (select count(*)::int from public.job_categories) cats,
              (select count(*)::int from public.packages) pkgs`,
    );
    expect(r.rows[0]).toEqual({ cities: 1, cats: 40, pkgs: 4 });
  });
});
