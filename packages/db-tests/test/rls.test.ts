// Row Level Security and grants: who can see and change what (ARCHITECTURE §5.4–5.5, PRD §20).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { as, bootDatabase, fails, rows } from '../src/harness';
import {
  claims,
  localityId,
  makeAdmin,
  makeApplication,
  makeCandidate,
  makeCompleteCandidate,
  makeEmployer,
  makeJob,
  sectorId,
} from '../src/fixtures';

let db: PGlite;
let empA: { userId: string; companyId: string };
let empB: { userId: string; companyId: string };
let cand: string;
let otherCand: string;
let jobA: string;
let jobB: string;
let draftA: string;
let appA: string;

beforeAll(async () => {
  db = await bootDatabase();
  empA = await makeEmployer(db);
  empB = await makeEmployer(db);
  cand = await makeCandidate(db);
  otherCand = await makeCandidate(db);
  jobA = await makeJob(db, empA, { activate: true, title: 'Picker packer A' });
  jobB = await makeJob(db, empB, { activate: true, title: 'Loader B' });
  draftA = await makeJob(db, empA, { title: 'Draft only A' });
  appA = await makeApplication(db, jobA, cand);
  await makeApplication(db, jobB, otherCand);
  await db.query(
    `insert into public.candidate_files (candidate_id, storage_path, original_name, mime, size_bytes, status)
     values ($1::uuid, $1::text || '/cv1.pdf', 'cv.pdf', 'application/pdf', 1000, 'active')`,
    [cand],
  );
  await db.query(
    `insert into public.consents (user_id, purpose, version, granted) values ($1, 'privacy_notice', 'v1', true)`,
    [cand],
  );
});
afterAll(async () => {
  await db?.close();
});

describe('baseline', () => {
  it('every table in public has RLS enabled', async () => {
    const r = await db.query<{ t: string }>(
      `select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(r.rows).toEqual([]);
  });

  it('anon can only read reference data and public settings (no guest job browsing, D-65)', async () => {
    const r = await db.query<{ t: string; p: string }>(
      `select table_name t, privilege_type p from information_schema.role_table_grants
       where grantee = 'anon' and table_schema = 'public' order by 1, 2`,
    );
    expect(r.rows.every((x) => x.p === 'SELECT')).toBe(true);
    expect(r.rows.map((x) => x.t).sort()).toEqual(
      [
        'app_settings',
        'cities',
        'job_categories',
        'localities',
        'sectors',
        'taxonomy_options',
      ].sort(),
    );
  });

  it('client roles have no access to the audit schema or app internals', async () => {
    const id = await makeCandidate(db);
    await as(db, claims.user(id), async (tx) => {
      await fails(tx, `select * from audit.audit_log`, [], /permission denied/);
      await fails(tx, `select * from app.job_transitions`, [], /permission denied/);
      await fails(tx, `select app.expire_due_jobs()`, [], /permission denied/);
    });
  });

  it('client roles have no write grant on any status, payment or moderation column', async () => {
    const r = await db.query<{ t: string; c: string; p: string }>(
      `select table_name t, column_name c, privilege_type p from information_schema.column_privileges
       where grantee in ('anon', 'authenticated') and privilege_type in ('INSERT', 'UPDATE') and table_schema = 'public'
         and (column_name in ('status', 'account_status', 'verification_state', 'scan_status', 'role', 'admin_role',
                              'moderation_reason', 'published_at', 'expires_at', 'featured_until', 'has_applications',
                              'company_id_override', 'profile_snapshot', 'paid_at', 'total_paise')
              or table_name in ('applications', 'orders', 'order_items', 'payment_transactions', 'payment_events',
                                'refunds', 'post_credits', 'credit_ledger', 'admin_users', 'admin_role_permissions',
                                'moderation_actions', 'packages', 'app_settings', 'job_status_history',
                                'application_status_history'))`,
    );
    // The single allowed exception: a candidate may mark their own CV deleted (policy restricts the value).
    expect(r.rows.filter((x) => !(x.t === 'candidate_files' && x.c === 'status'))).toEqual([]);
  });
});

describe('employer ↔ employer isolation', () => {
  it('an employer sees only their own company, jobs and applications', async () => {
    await as(db, claims.user(empA.userId), async (tx) => {
      expect(
        (await rows<{ id: string }>(tx, `select id from public.companies`)).map((r) => r.id),
      ).toEqual([empA.companyId]);
      const jobs = (await rows<{ id: string }>(tx, `select id from public.jobs`))
        .map((r) => r.id)
        .sort();
      expect(jobs).toEqual([jobA, draftA].sort());
      const apps = (await rows<{ id: string }>(tx, `select id from public.applications`)).map(
        (r) => r.id,
      );
      expect(apps).toEqual([appA]);
      expect(
        await rows(tx, `select * from public.orders where company_id = $1`, [empB.companyId]),
      ).toEqual([]);
    });
  });

  it("an employer cannot create jobs for another company or edit another company's draft", async () => {
    const draftB = await makeJob(db, empB, { title: 'Draft only B' });
    await as(db, claims.user(empA.userId), async (tx) => {
      await fails(
        tx,
        `insert into public.jobs (company_id, title, created_by) values ($1, 'Hijack', $2)`,
        [empB.companyId, empA.userId],
        /permission denied/,
      );
      await fails(tx, `update public.jobs set title = 'Hijacked' where id = $1`, [draftB], /permission denied/);
      await fails(tx, `delete from public.jobs where id = $1`, [draftB], /permission denied/);
      // Through the RPC another company's draft is simply not found.
      const r = await rows<{ r: { ok: boolean; error: string } }>(
        tx,
        `select public.save_job($1, '{"title":"Hijacked"}'::jsonb) as r`,
        [draftB],
      );
      expect(r[0]!.r).toMatchObject({ ok: false, error: 'not_found' });
    });
  });

  it('companies are never written directly by clients (RPC only), so no second company', async () => {
    const [sector, locality] = [await sectorId(db), await localityId(db)];
    await as(db, claims.user(empA.userId), async (tx) => {
      await fails(
        tx,
        `insert into public.companies (name, sector_id, contact_person, contact_email, contact_phone, address_line, locality_id, pincode, created_by)
         values ('Second Co', $1, 'X', 'x@example.test', '+919999900009', 'Addr', $2, '530026', $3)`,
        [sector, locality, empA.userId],
        /permission denied/,
      );
      await fails(
        tx,
        `update public.companies set name = 'Renamed directly' where id = $1`,
        [empA.companyId],
        /permission denied/,
      );
    });
  });
});

describe('job lifecycle is server-controlled', () => {
  it('employers create drafts but cannot publish, pause or change status directly', async () => {
    await as(db, claims.user(empA.userId), async (tx) => {
      const r = await rows<{ r: { ok: boolean; job_id: string } }>(
        tx,
        `select public.save_job(null, '{"title":"Kitchen helper"}'::jsonb) as r`,
      );
      expect(r[0]!.r.ok).toBe(true);
      const st = await rows<{ status: string }>(tx, `select status::text from public.jobs where id = $1`, [r[0]!.r.job_id]);
      expect(st[0]!.status).toBe('draft');
      await fails(
        tx,
        `update public.jobs set status = 'active' where id = $1`,
        [r[0]!.r.job_id],
        /permission denied/,
      );
      await fails(
        tx,
        `insert into public.jobs (company_id, title, created_by, status) values ($1, 'Sneaky', $2, 'active')`,
        [empA.companyId, empA.userId],
        /permission denied/,
      );
      // Active jobs are not client-editable (edits go through an audited RPC).
      await fails(tx, `update public.jobs set title = 'Changed live title' where id = $1`, [jobA], /permission denied/);
    });
  });

  it('illegal transitions are rejected even for trusted code', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`select set_config('samarth.actor_kind', 'employer', true)`);
        await tx.query(
          `update public.jobs set status = 'active', published_at = now(), expires_at = now() + interval '1 day' where id = $1`,
          [draftA],
        );
      }),
    ).rejects.toThrow(/illegal job transition draft -> active by employer/);
  });

  it('records status history and an audit entry for every status change', async () => {
    const h = await db.query<{ f: string | null; t: string }>(
      `select from_status::text f, to_status::text t from public.job_status_history where job_id = $1 order by created_at, id`,
      [jobA],
    );
    expect(h.rows.map((r) => `${r.f ?? ''}>${r.t}`).sort()).toEqual(
      ['>draft', 'draft>payment_pending', 'payment_pending>active'].sort(),
    );
    const a = await db.query(
      `select 1 from audit.audit_log where target_type = 'jobs' and target_id = $1`,
      [jobA],
    );
    expect(a.rows.length).toBeGreaterThanOrEqual(2);
  });

  it('expires listings whose validity has ended', async () => {
    const j = await makeJob(db, empA, { activate: true, title: 'Short lived' });
    await db.transaction(async (tx) => {
      await tx.query(`alter table public.jobs disable trigger jobs_enforce`);
      await tx.query(
        `update public.jobs set expires_at = now() - interval '1 minute' where id = $1`,
        [j],
      );
      await tx.query(`alter table public.jobs enable trigger jobs_enforce`);
    });
    const r = await db.query<{ n: number }>(`select app.expire_due_jobs() n`);
    expect(r.rows[0]!.n).toBeGreaterThanOrEqual(1);
    const s = await db.query<{ s: string }>(
      `select status::text s from public.jobs where id = $1`,
      [j],
    );
    expect(s.rows[0]!.s).toBe('expired');
  });
});

describe('public job discovery', () => {
  it('a completed candidate sees active jobs only, without employer contact data', async () => {
    const viewer = await makeCompleteCandidate(db);
    await as(db, claims.user(viewer), async (tx) => {
      const r = await rows<Record<string, unknown>>(tx, `select * from public.public_jobs`);
      const ids = r.map((x) => x.id);
      expect(ids).toContain(jobA);
      expect(ids).toContain(jobB);
      expect(ids).not.toContain(draftA);
      for (const col of [
        'contact_email',
        'contact_phone',
        'contact_person',
        'created_by',
        'gstin',
      ]) {
        expect(Object.keys(r[0]!)).not.toContain(col);
      }
      // Candidates read jobs only through the view: no rows from the base tables.
      expect(await rows(tx, `select * from public.jobs`)).toEqual([]);
      expect(await rows(tx, `select * from public.companies`)).toEqual([]);
    });
  });

  it('jobs of a suspended company disappear from discovery', async () => {
    const e = await makeEmployer(db);
    const j = await makeJob(db, e, { activate: true });
    await db.query(`update public.companies set account_status = 'suspended' where id = $1`, [
      e.companyId,
    ]);
    const viewer = await makeCompleteCandidate(db);
    await as(db, claims.user(viewer), async (tx) => {
      expect(await rows(tx, `select 1 from public.public_jobs where id = $1`, [j])).toEqual([]);
    });
  });
});

describe('candidate privacy (no candidate database in the MVP)', () => {
  it('employers cannot read candidate profiles, files, consents or preferences — even of their applicants', async () => {
    await as(db, claims.user(empA.userId), async (tx) => {
      expect(await rows(tx, `select * from public.candidate_profiles`)).toEqual([]);
      expect(await rows(tx, `select * from public.candidate_files`)).toEqual([]);
      expect(await rows(tx, `select * from public.consents`)).toEqual([]);
      expect(await rows(tx, `select * from public.candidate_preferred_categories`)).toEqual([]);
      expect(await rows(tx, `select * from public.saved_jobs`)).toEqual([]);
      // They see only the frozen snapshot on their own company's applications.
      const a = await rows<{ profile_snapshot: unknown }>(
        tx,
        `select profile_snapshot from public.applications`,
      );
      expect(a).toHaveLength(1);
    });
  });

  it('candidates see only their own profile, files and applications', async () => {
    await as(db, claims.user(otherCand), async (tx) => {
      const p = await rows<{ user_id: string }>(
        tx,
        `select user_id from public.candidate_profiles`,
      );
      expect(p.map((x) => x.user_id)).toEqual([otherCand]);
      expect(await rows(tx, `select * from public.candidate_files`)).toEqual([]);
      const a = await rows<{ id: string }>(tx, `select id from public.applications`);
      expect(a.map((x) => x.id)).not.toContain(appA);
      expect(await rows(tx, `select * from public.companies`)).toEqual([]);
    });
  });

  it('candidates cannot submit applications directly (server RPC only)', async () => {
    await as(db, claims.user(otherCand), async (tx) => {
      await fails(
        tx,
        `insert into public.applications (job_id, company_id, candidate_id, profile_snapshot, idempotency_key)
         values ($1, $2, $3, '{}', gen_random_uuid())`,
        [jobA, empA.companyId, otherCand],
        /permission denied/,
      );
    });
  });

  it('candidates cannot self-activate or mark a CV as scanned', async () => {
    await as(db, claims.user(otherCand), async (tx) => {
      const r = await rows<{ id: string }>(
        tx,
        `insert into public.candidate_files (candidate_id, storage_path, original_name, mime, size_bytes)
         values ($1::uuid, $1::text || '/x.pdf', 'x.pdf', 'application/pdf', 10) returning id`,
        [otherCand],
      );
      await fails(
        tx,
        `update public.candidate_files set status = 'active' where id = $1`,
        [r[0]!.id],
        /row-level security/,
      );
      await fails(
        tx,
        `update public.candidate_files set scan_status = 'clean' where id = $1`,
        [r[0]!.id],
        /permission denied/,
      );
      const d = await tx.query(
        `update public.candidate_files set status = 'deleted', deleted_at = now() where id = $1`,
        [r[0]!.id],
      );
      expect(d.affectedRows).toBe(1);
    });
  });

  it('the candidate database package is never visible or purchasable', async () => {
    await as(db, claims.user(empA.userId), async (tx) => {
      const p = await rows<{ code: string }>(tx, `select code from public.packages`);
      expect(p.map((x) => x.code).sort()).toEqual(['bundle_5', 'featured_7d', 'standard_post']);
    });
    await expect(
      db.query(
        `update public.packages set is_purchasable = true where code = 'candidate_database'`,
      ),
    ).rejects.toThrow(/candidate_database_never_purchasable/);
    const order = await db.query<{ id: string }>(
      `insert into public.orders (company_id, subtotal_paise, tax_paise, total_paise, tax_mode, tax_rate_bps, idempotency_key, created_by)
       values ($1, 0, 0, 0, 'exclusive', 1800, gen_random_uuid(), $2) returning id`,
      [empA.companyId, empA.userId],
    );
    await expect(
      db.query(
        `insert into public.order_items (order_id, package_id, package_snapshot, quantity, unit_price_paise, line_total_paise)
         select $1, id, '{}', 1, 0, 0 from public.packages where code = 'candidate_database'`,
        [order.rows[0]!.id],
      ),
    ).rejects.toThrow(/not purchasable/);
  });
});

describe('applications', () => {
  it('one application per candidate per job', async () => {
    await expect(makeApplication(db, jobA, cand)).rejects.toThrow(/applications_one_per_job/);
  });

  it('cannot apply to a draft job', async () => {
    await expect(makeApplication(db, draftA, otherCand)).rejects.toThrow(
      /not accepting applications/,
    );
  });

  it('status moves forward only; corrections need a note', async () => {
    const c = await makeCandidate(db);
    const app = await makeApplication(db, jobA, c);
    await db.query(`update public.applications set status = 'shortlisted' where id = $1`, [app]);
    await db.query(`update public.applications set status = 'selected' where id = $1`, [app]);
    await expect(
      db.query(`update public.applications set status = 'shortlisted' where id = $1`, [app]),
    ).rejects.toThrow(/illegal application transition selected -> shortlisted/);
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`select set_config('samarth.is_correction', 'on', true)`);
        await tx.query(`update public.applications set status = 'shortlisted' where id = $1`, [
          app,
        ]);
      }),
    ).rejects.toThrow(/requires a note/);
    await db.transaction(async (tx) => {
      await tx.query(`select set_config('samarth.is_correction', 'on', true)`);
      await tx.query(`select set_config('samarth.note', 'Selected by mistake', true)`);
      await tx.query(`update public.applications set status = 'shortlisted' where id = $1`, [app]);
    });
    const h = await db.query<{ n: number }>(
      `select count(*)::int n from public.application_status_history where application_id = $1`,
      [app],
    );
    expect(h.rows[0]!.n).toBe(4); // applied, shortlisted, selected, corrected → shortlisted
  });

  it('submitted application data is immutable', async () => {
    await expect(
      db.query(
        `update public.applications set profile_snapshot = '{"full_name":"Changed"}' where id = $1`,
        [appA],
      ),
    ).rejects.toThrow(/cannot change/);
  });

  it('a suspended company loses applicant access (D-50)', async () => {
    const e = await makeEmployer(db);
    const j = await makeJob(db, e, { activate: true });
    await makeApplication(db, j, await makeCandidate(db));
    await db.query(`update public.companies set account_status = 'suspended' where id = $1`, [
      e.companyId,
    ]);
    await as(db, claims.user(e.userId), async (tx) => {
      expect(await rows(tx, `select * from public.applications`)).toEqual([]);
    });
  });
});

describe('append-only records', () => {
  it('audit log, status history and credit ledger cannot be changed', async () => {
    await expect(db.query(`delete from audit.audit_log`)).rejects.toThrow(/append-only/);
    await expect(db.query(`update public.job_status_history set note = 'x'`)).rejects.toThrow(
      /append-only/,
    );
    await expect(db.query(`delete from public.application_status_history`)).rejects.toThrow(
      /append-only/,
    );
    await expect(db.query(`delete from public.consents`)).rejects.toThrow(/append-only/);
  });
});

describe('storage', () => {
  const put = (bucket: string, name: string) =>
    `insert into storage.objects (bucket_id, name) values ('${bucket}', '${name}')`;

  it('candidates upload CVs only into their own folder', async () => {
    await as(db, claims.user(cand), async (tx) => {
      await tx.query(put('candidate-files', `${cand}/cv2.pdf`));
      await fails(tx, put('candidate-files', `${otherCand}/cv.pdf`), [], /row-level security/);
      await fails(tx, put('candidate-files', `${cand}/run.exe`), [], /row-level security/);
    });
  });

  it('employers and other candidates cannot read a CV object', async () => {
    await db.query(put('candidate-files', `${cand}/cv-owner.pdf`));
    for (const who of [empA.userId, otherCand]) {
      await as(db, claims.user(who), async (tx) => {
        expect(
          await rows(tx, `select * from storage.objects where bucket_id = 'candidate-files'`),
        ).toEqual([]);
      });
    }
    await as(db, claims.user(cand), async (tx) => {
      expect(
        (await rows(tx, `select * from storage.objects where bucket_id = 'candidate-files'`))
          .length,
      ).toBeGreaterThan(0);
    });
  });

  it('employers write logos only into their own company folder', async () => {
    await as(db, claims.user(empA.userId), async (tx) => {
      await tx.query(put('company-logos', `${empA.companyId}/logo.png`));
      await fails(tx, put('company-logos', `${empB.companyId}/logo.png`), [], /row-level security/);
    });
  });
});

describe('admins', () => {
  it('read access requires MFA and an active Admin', async () => {
    const ops = await makeAdmin(db);
    await as(db, claims.user(ops, 'aal1'), async (tx) => {
      expect(await rows(tx, `select * from public.companies`)).toEqual([]);
    });
    await as(db, claims.user(ops, 'aal2'), async (tx) => {
      expect((await rows(tx, `select * from public.companies`)).length).toBeGreaterThanOrEqual(2);
    });
    const inactive = await makeAdmin(db);
    await db.query(`update public.admin_users set is_active = false where user_id = $1`, [inactive]);
    await as(db, claims.user(inactive, 'aal2'), async (tx) => {
      expect(await rows(tx, `select * from public.companies`)).toEqual([]);
      expect(await rows(tx, `select * from public.orders`)).toEqual([]);
    });
  });

  it('even admins have no direct read of candidate PII tables (logged RPC only)', async () => {
    const sa = await makeAdmin(db);
    await as(db, claims.user(sa, 'aal2'), async (tx) => {
      expect(await rows(tx, `select * from public.candidate_profiles`)).toEqual([]);
      expect(await rows(tx, `select * from public.candidate_files`)).toEqual([]);
    });
  });
});

describe('function privileges', () => {
  it('client roles can execute only the RLS helper allowlist', async () => {
    const r = await db.query<{ f: string }>(
      `select distinct p.oid::regprocedure::text f
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('app', 'public', 'audit') and p.prokind = 'f'
         and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
       order by 1`,
    );
    expect(r.rows.map((x) => x.f)).toEqual(
      [
        'app.are_taxonomy_codes(taxonomy_kind,text[])',
        'app.can_browse_jobs()',
        'app.ctx(text)',
        'app.has_permission(text)',
        'app.is_active_user()',
        'app.is_candidate()',
        'app.is_employer()',
        'app.is_launch_locality(uuid)',
        'app.is_taxonomy_code(taxonomy_kind,text)',
        'app.jsonb_texts(jsonb)',
        'app.jsonb_uuids(jsonb)',
        'app.monthly_pay(integer,salary_period)',
        'app.prefix_tsquery(text)',
        'app.my_company_ids(boolean)',
        'app.my_role()',
        // Company permission helpers used by RLS (Enterprise E1, D-76).
        'app.has_company_permission(uuid,text,boolean)',
        'app.my_company_id()',
        'app.my_company_role(uuid)',
        'app.is_job_assignee(uuid,uuid)',
        'app.can_view_job(uuid,uuid,uuid)',
        'app.can_manage_job(uuid,uuid,uuid)',
        'app.can_view_job_applications(uuid,uuid)',
        // Employer RPCs (Enterprise E1); each checks the caller and company permission inside.
        'company_verification_history()',
        'employer_me()',
        'save_company_profile(jsonb)',
        'set_company_logo(text)',
        'submit_company_verification(text)',
        'update_employer_profile(text)',
        'invite_company_member(text,text)',
        'resend_company_invitation(uuid)',
        'revoke_company_invitation(uuid)',
        'preview_company_invitation(text)',
        'accept_company_invitation(text)',
        'accept_my_invitation(uuid)',
        'set_company_member_role(uuid,text)',
        'set_company_member_active(uuid,boolean)',
        'set_company_member_billing_access(uuid,text)',
        'remove_company_member(uuid)',
        'transfer_company_ownership(uuid)',
        'set_job_assignees(uuid,uuid[])',
        'company_team()',
        'company_activity(integer)',
        'admin_me()',
        'save_job(uuid,jsonb)',
        'job_action(uuid,text,text)',
        'duplicate_job(uuid)',
        'delete_job_draft(uuid)',
        'employer_jobs(jsonb)',
        'employer_job(uuid)',
        // Checkout, credits and billing (Enterprise E5); payment-server functions are service-role only.
        'create_checkout(uuid,jsonb,uuid)',
        'cancel_checkout(uuid)',
        'publish_with_credit(uuid)',
        'employer_checkout(uuid)',
        'employer_order(uuid)',
        'employer_billing()',
        'admin_packages()',
        'admin_update_credit_policy(jsonb,text)',
        // D-98 live edit moderation
        'admin_job_revision(uuid)',
        'admin_job_revisions(text)',
        'admin_review_job_revision(uuid,text,text)',
        'employer_job_revisions(uuid)',
        'withdraw_job_revision(uuid)',
        'admin_update_package(uuid,jsonb,text)',
        // Release Phase 2 employer insights; scoped by app.can_view_job / applications / billing.view.
        'employer_dashboard()',
        'employer_analytics(integer)',
        // Release candidate admin operations; each requires app.has_permission (single Admin, aal2).
        'admin_add_note(text,uuid,text)',
        'admin_audit_categories()',
        'admin_audit_log(timestamp with time zone,timestamp with time zone,text,text,text,text,text,bigint,integer)',
        'admin_candidate(uuid)',
        'admin_candidates(text,text,integer,integer)',
        'admin_companies(text,text,text,uuid,integer,integer)',
        'admin_company(uuid)',
        'admin_create_data_request(uuid,text,text)',
        'admin_cv_access(uuid,text)',
        'admin_dashboard()',
        'admin_data_request(uuid)',
        'admin_data_request_export(uuid)',
        'admin_data_requests(text)',
        'admin_erase_candidate(uuid)',
        'admin_finish_erasure(uuid,integer)',
        'admin_job(uuid)',
        'admin_jobs(text,text,boolean,integer,integer)',
        'admin_moderate_job(uuid,text,text,text,uuid)',
        'admin_order(uuid)',
        'admin_orders(text,text,integer,integer)',
        'admin_refunds(text)',
        'admin_report(uuid)',
        'admin_reports(text,integer,integer)',
        'admin_request_refund(uuid,bigint,text,boolean)',
        'admin_resolve_order_exception(uuid,text,text)',
        'admin_retry_refund(uuid,text)',
        'admin_review_refund(uuid,text,text)',
        'admin_set_account_status(uuid,text,text,uuid)',
        'admin_set_company_status(uuid,text,text,uuid)',
        'admin_set_company_verification(uuid,text,text)',
        'admin_settings()',
        'admin_update_data_request(uuid,text,text)',
        'admin_update_report(uuid,text,text)',
        'admin_update_setting(text,jsonb,text)',
        // E6 applicant tracking; each checks the caller's applicant scope and company permission.
        'employer_applicants(jsonb)',
        'employer_application(uuid)',
        'employer_interviews(text,integer)',
        'employer_set_application_status(uuid,text,text)',
        'add_application_note(uuid,text)',
        'schedule_interview(uuid,jsonb)',
        'reschedule_interview(uuid,jsonb)',
        'cancel_interview(uuid,text)',
        'employer_cv_access(uuid)',
        // Candidate RPCs (employee S1); each checks the caller inside.
        'activate_cv(uuid)',
        'admin_mark_payout_paid(uuid,text)',
        'admin_payout_requests(text)',
        'admin_referral_flags(text)',
        'admin_review_payout(uuid,boolean,text)',
        'admin_review_referral_flag(uuid,boolean,text)',
        'apply_to_job(uuid,uuid)',
        'apply_referral_code(text)',
        'complete_onboarding()',
        'confirm_age_18_plus(boolean)',
        'get_public_job(uuid)',
        'home_feed()',
        'my_application(uuid)',
        'my_applications()',
        'my_profile_status()',
        'my_rewards()',
        'record_referral_share()',
        'register_push_token(text,text)',
        'unregister_push_token(text)',
        'request_payout(text)',
        'my_saved_jobs()',
        'report_job(uuid,text,text)',
        'search_jobs(jsonb,text,integer,integer)',
        'set_job_saved(uuid,boolean)',
        'request_account_deletion(text)',
        'set_preferred_categories(uuid[])',
        'track_event(text,jsonb,text,text)',
      ].sort(),
    );
  });

  it('clients cannot forge audit entries or touch rate limits', async () => {
    await as(db, claims.user(cand), async (tx) => {
      await fails(
        tx,
        `select app.write_audit('x', 'jobs', 'x', null, null)`,
        [],
        /permission denied/,
      );
      await fails(
        tx,
        `select app.rate_limit('otp', 'x', 1, interval '1 minute')`,
        [],
        /permission denied/,
      );
    });
  });
});
