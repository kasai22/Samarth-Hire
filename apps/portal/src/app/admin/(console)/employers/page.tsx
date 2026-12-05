import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fmtDate, fmtNumber } from '@/lib/format';
import { FilterSelect, FilterText, Pager, qs, StatusBadge } from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT, intParam } from '@/server/admin-data';
import { getSectors } from '@/server/reference';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Employers' };
export const dynamic = 'force-dynamic';

const LIMIT = 50;
const VERIFICATION = ['queue', 'unverified', 'pending', 'under_review', 'info_requested', 'verified', 'rejected'];
const STATUS = ['active', 'suspended'];

interface Row {
  id: string;
  name: string;
  sector: string;
  verification_state: string;
  account_status: string;
  created_at: string;
  verification_submitted_at: string | null;
  active_jobs: number;
  members: number;
}

/** Employer directory: search, verification and status filters, sector filter (employers.read). */
export default async function EmployersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; verification?: string; status?: string; sector?: string; offset?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'employers.read')) notFound();
  const [t, sp, sectors] = await Promise.all([adminT(), searchParams, getSectors()]);
  const verification = VERIFICATION.includes(sp.verification ?? '') ? sp.verification : undefined;
  const status = STATUS.includes(sp.status ?? '') ? sp.status : undefined;
  const sector = sectors.some((s) => s.value === sp.sector) ? sp.sector : undefined;
  const q = (sp.q ?? '').slice(0, 120) || undefined;
  const offset = intParam(sp.offset, 0, 100000, 0);
  const res = await adminRead<{ total: number; items: Row[] }>('admin_companies', {
    p_query: q ?? null,
    p_verification: verification ?? null,
    p_status: status ?? null,
    p_sector: sector ?? null,
    p_limit: LIMIT,
    p_offset: offset,
  });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const { total, items } = res.data;
  const params = { q, verification, status, sector };

  return (
    <>
      <PageHeader title={t('admin.employers.title')} />
      <form className="portal-filters portal-gap" action="/employers" method="get" role="search">
        <FilterText id="f-q" name="q" label={t('admin.employers.search')} value={q} placeholder={t('admin.employers.searchHint')} />
        <FilterSelect
          id="f-ver"
          name="verification"
          label={t('admin.employers.verification')}
          any={t('admin.common.any')}
          value={verification}
          options={VERIFICATION.map((v) => ({ value: v, label: t(`admin.employers.verificationFilter.${v}`) }))}
        />
        <FilterSelect
          id="f-status"
          name="status"
          label={t('admin.common.accountStatus')}
          any={t('admin.common.any')}
          value={status}
          options={STATUS.map((v) => ({ value: v, label: t(`admin.statuses.${v}`) }))}
        />
        <FilterSelect
          id="f-sector"
          name="sector"
          label={t('admin.employers.sector')}
          any={t('admin.common.any')}
          value={sector}
          options={sectors}
        />
        <div className="portal-form__actions">
          <button type="submit" className="sm-btn sm-btn--primary sm-btn--sm">
            {t('admin.common.apply')}
          </button>
          <Link href="/employers" className="sm-btn sm-btn--ghost sm-btn--sm">
            {t('admin.common.reset')}
          </Link>
        </div>
      </form>
      {items.length === 0 ? (
        <EmptyState icon="briefcase" title={t('admin.employers.emptyTitle')} body={t('admin.common.emptyFiltered')} />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.employers.col.company')}</th>
                  <th scope="col">{t('admin.employers.verification')}</th>
                  <th scope="col">{t('admin.common.accountStatus')}</th>
                  <th scope="col" className="sm-num">{t('admin.employers.col.activeJobs')}</th>
                  <th scope="col" className="sm-num">{t('admin.employers.col.members')}</th>
                  <th scope="col">{t('admin.employers.col.registered')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/employers/${c.id}`} className="sm-link">
                        {c.name}
                      </Link>
                      <div className="sm-table__sub">{c.sector}</div>
                    </td>
                    <td>
                      <StatusBadge t={t} status={c.verification_state} />
                      {c.verification_submitted_at ? (
                        <div className="sm-table__sub">{t('admin.employers.submitted', { at: fmtDate(c.verification_submitted_at) })}</div>
                      ) : null}
                    </td>
                    <td>
                      <StatusBadge t={t} status={c.account_status} />
                    </td>
                    <td className="sm-num">{fmtNumber(c.active_jobs)}</td>
                    <td className="sm-num">{fmtNumber(c.members)}</td>
                    <td>{fmtDate(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager t={t} total={total} offset={offset} limit={LIMIT} href={(o) => `/employers${qs({ ...params, offset: o })}`} />
        </section>
      )}
    </>
  );
}
