// Boots an in-memory Postgres (PGlite), applies the Supabase shim, every migration in
// supabase/migrations (in filename order) and supabase/seed.sql. Used only by tests.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '../../..');
export const migrationsDir = join(repoRoot, 'supabase/migrations');

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

function describeError(sql: string, err: unknown): string {
  const e = err as { message: string; position?: string; where?: string };
  const pos = Number(e.position);
  const line = pos > 0 ? sql.slice(0, pos).split('\n').length : undefined;
  return `${e.message}${line ? ` (line ${line})` : ''}${e.where ? ` [${e.where}]` : ''}`;
}

async function run(db: PGlite, label: string, sql: string): Promise<void> {
  try {
    await db.exec(sql);
  } catch (err) {
    throw new Error(`${label} failed: ${describeError(sql, err)}`);
  }
}

export async function bootDatabase(opts: { seed?: boolean } = {}): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pgcrypto, pg_trgm } });
  await db.exec(readFileSync(join(here, '../shim/supabase-shim.sql'), 'utf8'));
  for (const file of migrationFiles()) {
    await run(db, `migration ${file}`, readFileSync(join(migrationsDir, file), 'utf8'));
  }
  if (opts.seed !== false) {
    await run(db, 'seed.sql', readFileSync(join(repoRoot, 'supabase/seed.sql'), 'utf8'));
  }
  return db;
}

export type Claims = {
  sub?: string;
  role?: 'anon' | 'authenticated' | 'service_role';
  aal?: 'aal1' | 'aal2';
  [k: string]: unknown;
};

type Tx = Transaction;

/**
 * Runs `fn` inside a transaction as a Supabase API role with the given JWT claims,
 * the same way PostgREST does (SET LOCAL ROLE + request.jwt.claims). Always rolls back
 * unless `commit` is true, so tests do not leak state.
 *
 * PGlite has a single connection: never call `db.query` inside `fn` (it queues behind the open
 * transaction and deadlocks). Prepare ids before calling `as`, and use `tx` inside.
 */
export async function as<T>(
  db: PGlite,
  claims: Claims,
  fn: (tx: Tx) => Promise<T>,
  opts: { commit?: boolean } = {},
): Promise<T> {
  const role = claims.role ?? (claims.sub ? 'authenticated' : 'anon');
  const full = { aal: 'aal1', ...claims, role };
  let result: T | undefined;
  const rollback = new Error('__rollback__');
  try {
    await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(full)]);
      if (full.sub)
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [String(full.sub)]);
      await tx.exec(`set local role ${role}`);
      result = await fn(tx);
      if (!opts.commit) throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  }
  return result as T;
}

/** Runs `fn` as the database owner (migrations/service context) and commits. */
export async function asOwner<T>(db: PGlite, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}

/** Creates an auth user the way GoTrue would and returns its id. */
export async function createAuthUser(
  db: PGlite,
  u: {
    phone?: string;
    email?: string;
    appMeta?: Record<string, unknown>;
    userMeta?: Record<string, unknown>;
  },
): Promise<string> {
  const res = await db.query<{ id: string }>(
    `insert into auth.users (phone, email, phone_confirmed_at, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
     values ($1, $2, case when $1::text is not null then now() end, case when $2::text is not null then now() end, $3, $4)
     returning id`,
    [
      u.phone ?? null,
      u.email ?? null,
      JSON.stringify(u.appMeta ?? {}),
      JSON.stringify(u.userMeta ?? {}),
    ],
  );
  return res.rows[0]!.id;
}

/** Expects `p` to reject with a Postgres error whose message matches `re`. */
export async function rejects(p: Promise<unknown>, re: RegExp): Promise<string> {
  try {
    await p;
  } catch (err) {
    const msg = (err as Error).message;
    if (!re.test(msg)) throw new Error(`expected error matching ${re}, got: ${msg}`);
    return msg;
  }
  throw new Error(`expected error matching ${re}, but the statement succeeded`);
}

/**
 * Inside an `as(...)` session: runs `sql` under a savepoint and expects it to fail with `re`,
 * leaving the session usable for further statements.
 */
export async function fails(tx: Tx, sql: string, params: unknown[], re: RegExp): Promise<string> {
  await tx.exec('savepoint expect_failure');
  try {
    return await rejects(tx.query(sql, params), re);
  } finally {
    await tx.exec('rollback to savepoint expect_failure');
  }
}

/** Inside an `as(...)` session: rows visible to the current role. */
export async function rows<T = Record<string, unknown>>(
  tx: Tx,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return (await tx.query<T>(sql, params)).rows;
}
