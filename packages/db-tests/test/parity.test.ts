// The TypeScript domain package and the database must agree on every enum, state machine and
// permission. The UI uses the TS copies to decide what to show; the database enforces them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import {
  ACCOUNT_STATUSES,
  ACTOR_KINDS,
  ADMIN_ROLE_DB_VALUES,
  BILLING_ACCESS,
  COMPANY_PERMISSIONS,
  COMPANY_ROLE_PERMISSIONS,
  COMPANY_ROLES,
  isMinorTextEdit,
  JOB_EDIT_IMMEDIATE,
  JOB_EDIT_MATERIAL,
  JOB_EDIT_MINOR_ELIGIBLE,
  levenshtein,
  normalizeEditText,
  memberPermissionAllowed,
  APPLICATION_STATUSES,
  CONSENT_PURPOSES,
  FULFILMENT_STATUSES,
  JOB_STATUSES,
  JOB_TRANSITIONS,
  JOB_LOCKED_AFTER_APPLICATIONS,
  LANGUAGES,
  ORDER_EXCEPTIONS,
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  PACKAGE_KINDS,
  PERMISSIONS,
  REFERRAL_STATUSES,
  REPORT_STATUSES,
  REPORT_TARGETS,
  ROLE_PERMISSIONS,
  SALARY_PERIODS,
  TAX_MODES,
  TAXONOMY_KINDS,
  USER_ROLES,
  VERIFICATION_STATES,
  isStandardApplicationTransition,
  INTERVIEW_KINDS,
  INTERVIEW_STATUSES,
} from '@samarth/shared';
import { bootDatabase } from '../src/harness';

let db: PGlite;
beforeAll(async () => {
  db = await bootDatabase({ seed: false });
});
afterAll(async () => {
  await db?.close();
});

async function enumValues(name: string): Promise<string[]> {
  const r = await db.query<{ v: string }>(
    `select e.enumlabel v from pg_enum e join pg_type t on t.oid = e.enumtypid
     join pg_namespace n on n.oid = t.typnamespace
     where n.nspname = 'public' and t.typname = $1 order by e.enumsortorder`,
    [name],
  );
  return r.rows.map((x) => x.v);
}

const pairs = (rows: { f: string; t: string }[]) => rows.map((r) => `${r.f}>${r.t}`).sort();

describe('enum parity (packages/shared ↔ Postgres)', () => {
  const map: Record<string, readonly string[]> = {
    user_role: USER_ROLES,
    account_status: ACCOUNT_STATUSES,
    app_language: LANGUAGES,
    admin_role: ADMIN_ROLE_DB_VALUES,
    job_status: JOB_STATUSES,
    application_status: APPLICATION_STATUSES,
    order_status: ORDER_STATUSES,
    fulfilment_status: FULFILMENT_STATUSES,
    order_exception: ORDER_EXCEPTIONS,
    package_kind: PACKAGE_KINDS,
    tax_mode: TAX_MODES,
    salary_period: SALARY_PERIODS,
    verification_state: VERIFICATION_STATES,
    report_target: REPORT_TARGETS,
    report_status: REPORT_STATUSES,
    actor_kind: ACTOR_KINDS,
    taxonomy_kind: TAXONOMY_KINDS,
    consent_purpose: CONSENT_PURPOSES,
    referral_status: REFERRAL_STATUSES,
  };
  for (const [sqlName, tsValues] of Object.entries(map)) {
    it(sqlName, async () => {
      expect(await enumValues(sqlName)).toEqual([...tsValues]);
    });
  }
});

describe('check-constraint parity (D-85 interviews)', () => {
  /** The quoted values of a column's `in (...)` check constraint. */
  async function checkValues(table: string, constraintCol: string): Promise<string[]> {
    const r = await db.query<{ d: string }>(
      `select pg_get_constraintdef(c.oid) d from pg_constraint c
       join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
       where n.nspname = 'public' and t.relname = $1 and c.contype = 'c'`,
      [table],
    );
    const def = r.rows.map((x) => x.d).find((d) => d.startsWith(`CHECK ((${constraintCol} = ANY`))!;
    return [...def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]!);
  }
  it('interview kinds and statuses', async () => {
    expect(await checkValues('interviews', 'kind')).toEqual([...INTERVIEW_KINDS]);
    expect(await checkValues('interviews', 'status')).toEqual([...INTERVIEW_STATUSES]);
  });
});

describe('state machine parity', () => {
  it('job transitions (including who may trigger them)', async () => {
    const r = await db.query<{ f: string; t: string; a: string }>(
      `select from_status::text f, to_status::text t, actor::text a from app.job_transitions`,
    );
    const sql = r.rows.map((x) => `${x.f}>${x.t}@${x.a}`).sort();
    const ts = JOB_TRANSITIONS.flatMap((t) => t.actors.map((a) => `${t.from}>${t.to}@${a}`)).sort();
    expect(sql).toEqual(ts);
  });

  it('application transitions', async () => {
    const r = await db.query<{ f: string; t: string }>(
      `select from_status::text f, to_status::text t from app.application_transitions`,
    );
    const ts = APPLICATION_STATUSES.flatMap((f) =>
      APPLICATION_STATUSES.filter((t) => isStandardApplicationTransition(f, t)).map((t) => ({
        f,
        t,
      })),
    );
    expect(pairs(r.rows)).toEqual(pairs(ts));
  });

  it('order transitions', async () => {
    const r = await db.query<{ f: string; t: string }>(
      `select from_status::text f, to_status::text t from app.order_transitions`,
    );
    const ts = Object.entries(ORDER_TRANSITIONS).flatMap(([f, tos]) => tos.map((t) => ({ f, t })));
    expect(pairs(r.rows)).toEqual(pairs(ts));
  });
});

describe('admin permission matrix parity', () => {
  it('matches ROLE_PERMISSIONS exactly', async () => {
    const r = await db.query<{ f: string; t: string }>(
      `select admin_role::text f, permission t from public.admin_role_permissions`,
    );
    const ts = Object.entries(ROLE_PERMISSIONS).flatMap(([f, ps]) => ps.map((t) => ({ f, t })));
    expect(pairs(r.rows)).toEqual(pairs(ts));
  });

  it('only uses known permission keys', async () => {
    const r = await db.query<{ p: string }>(
      `select distinct permission p from public.admin_role_permissions`,
    );
    for (const { p } of r.rows) expect(PERMISSIONS).toContain(p);
  });
});

describe('company permission matrix parity (D-76)', () => {
  it('matches COMPANY_ROLE_PERMISSIONS exactly', async () => {
    const r = await db.query<{ f: string; t: string }>(
      `select member_role f, permission t from public.company_role_permissions`,
    );
    const ts = Object.entries(COMPANY_ROLE_PERMISSIONS).flatMap(([f, ps]) =>
      ps.map((t) => ({ f, t })),
    );
    expect(pairs(r.rows)).toEqual(pairs(ts));
  });

  it('only uses known permission keys', async () => {
    const r = await db.query<{ p: string }>(
      `select distinct permission p from public.company_role_permissions`,
    );
    for (const { p } of r.rows) expect(COMPANY_PERMISSIONS).toContain(p);
  });

  it('billing access narrows permissions the same way in SQL and TS (D-104)', async () => {
    const r = await db.query<{ role: string; access: string; perm: string; ok: boolean }>(
      `select r role, a access, p perm, app.member_permission_allowed(r, a, p) ok
       from unnest($1::text[]) r, unnest($2::text[]) a, unnest($3::text[]) p`,
      [COMPANY_ROLES, BILLING_ACCESS, COMPANY_PERMISSIONS],
    );
    expect(r.rows.length).toBe(COMPANY_ROLES.length * BILLING_ACCESS.length * COMPANY_PERMISSIONS.length);
    for (const x of r.rows) {
      expect([x.role, x.access, x.perm, x.ok]).toEqual([
        x.role,
        x.access,
        x.perm,
        memberPermissionAllowed(x.role as never, x.access as never, x.perm as never),
      ]);
    }
  });
});

describe('job edit locks parity (D-16)', () => {
  it('SQL locks the same fields as JOB_LOCKED_AFTER_APPLICATIONS', async () => {
    const r = await db.query<{ f: string[] }>(`select app.job_locked_fields() f`);
    const snake = JOB_LOCKED_AFTER_APPLICATIONS.map((k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`));
    expect([...r.rows[0]!.f].sort()).toEqual([...snake].sort());
  });
});

describe('live job edit rules parity (D-98)', () => {
  it('classifies the same fields in SQL and TS', async () => {
    const r = await db.query<{ f: string; c: string }>(
      `select f, app.job_edit_field_class(f) c from unnest(app.job_edit_fields()) f`,
    );
    const ts = [
      ...JOB_EDIT_IMMEDIATE.map((f) => ({ f, c: 'immediate' })),
      ...JOB_EDIT_MINOR_ELIGIBLE.map((f) => ({ f, c: 'minor_eligible' })),
      ...JOB_EDIT_MATERIAL.map((f) => ({ f, c: 'material' })),
    ];
    const key = (x: { f: string; c: string }) => `${x.f}:${x.c}`;
    expect(r.rows.map(key).sort()).toEqual(ts.map(key).sort());
  });

  const NL = String.fromCharCode(10);
  // Each pair is [old, new, expected minor?]. The same answers must come from SQL and TS.
  const CASES: [string, string, boolean][] = [
    ['We need a delivery executive.', 'We need a delivery executive', true],
    ['we need a DELIVERY executive', 'We need a delivery executive.', true],
    ['Line one' + NL + 'Line two', 'Line one' + NL + NL + 'Line two  ', true],
    ['Must have expereince in billing.', 'Must have experience in billing.', true],
    ['Recieve and check stock', 'Receive and check stock', true],
    ['Handle cash at counter', 'Handle the cash at the counter', true],
    ['Salary 15000 per month', 'Salary 18000 per month', false],
    ['2 years experience', '3 years experience', false],
    ['Two wheeler licence required', 'Two wheeler licence not required', false],
    ["Freshers can apply", "Freshers can't apply", false],
    ['Must speak Telugu', 'Must speak Hindi', false],
    ['Must speak Telugu and Hindi', 'Must speak Telugu or Hindi', false],
    ['Must speak Telugu', 'May speak Telugu', false],
    ['Pack orders in the warehouse', 'Pack and deliver orders in the warehouse', false],
    ['Work in Gajuwaka', 'Work in Gajuwaka. Night shifts and weekend work included as needed.', false],
    ['Customer support', '', false],
    ['', 'Customer support', false],
    ['తెలుగు మాట్లాడాలి', 'తెలుగు మాట్లాడాలి.', true],
    ['అనుభవం అవసరం', 'అనుభవం అవసరం లేదు', false],
    ['Same text', 'Same text', true],
  ];

  it('the minor-correction check agrees with SQL on every case', async () => {
    for (const [a, b, expected] of CASES) {
      const r = await db.query<{ m: boolean; n: string; l: number }>(
        `select app.is_minor_text_edit($1, $2) m, app.normalize_edit_text($1) n, app.levenshtein($1, $2) l`,
        [a, b],
      );
      expect([a, b, isMinorTextEdit(a, b)]).toEqual([a, b, expected]);
      expect([a, b, r.rows[0]!.m]).toEqual([a, b, expected]);
      expect(r.rows[0]!.n).toBe(normalizeEditText(a));
      expect(r.rows[0]!.l).toBe(levenshtein(a, b));
    }
  });
});
