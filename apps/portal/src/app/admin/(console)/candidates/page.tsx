import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fmtDate, fmtNumber } from '@/lib/format';
import { FilterSelect, FilterText, Pager, qs, StatusBadge } from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT, intParam } from '@/server/admin-data';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Candidates' };
export const dynamic = 'force-dynamic';

const LIMIT = 50;
const STATUS = ['active', 'suspended', 'deletion_requested', 'deleted'];

interface Row {
  user_id: string;
  full_name: string | null;
  mobile: string | null;
  account_status: string;
  created_at: string;
  profile_complete: boolean;
  locality: string | null;
  applications: number;
  reports_against: number;
}

/** Candidate lookup by name or mobile digits; numbers are masked in the list (candidates.read). */
export default async function CandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; offset?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'candidates.read')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const status = STATUS.includes(sp.status ?? '') ? sp.status : undefined;
  const q = (sp.q ?? '').slice(0, 120) || undefined;
  const offset = intParam(sp.offset, 0, 100000, 0);
  const res = await adminRead<{ total: number; items: Row[] }>('admin_candidates', {
    p_query: q ?? null,
    p_status: status ?? null,
    p_limit: LIMIT,
    p_offset: offset,
  });
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const { total, items } = res.data;

  return (
    <>
      <PageHeader title={t('admin.candidates.title')} />
      <p className="portal-muted portal-gap">{t('admin.candidates.privacyNote')}</p>
      <form className="portal-filters portal-gap" action="/candidates" method="get" role="search">
        <FilterText id="f-q" name="q" label={t('admin.candidates.search')} value={q} placeholder={t('admin.candidates.searchHint')} />
        <FilterSelect
          id="f-status"
          name="status"
          label={t('admin.common.accountStatus')}
          any={t('admin.common.any')}
          value={status}
          options={STATUS.map((v) => ({ value: v, label: t(`admin.statuses.${v}`) }))}
        />
        <div className="portal-form__actions">
          <button type="submit" className="sm-btn sm-btn--primary sm-btn--sm">
            {t('admin.common.apply')}
          </button>
          <Link href="/candidates" className="sm-btn sm-btn--ghost sm-btn--sm">
            {t('admin.common.reset')}
          </Link>
        </div>
      </form>
      {items.length === 0 ? (
        <EmptyState icon="user" title={t('admin.candidates.emptyTitle')} body={t('admin.common.emptyFiltered')} />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.candidates.col.candidate')}</th>
                  <th scope="col">{t('admin.common.accountStatus')}</th>
                  <th scope="col">{t('admin.candidates.col.profile')}</th>
                  <th scope="col" className="sm-num">{t('admin.candidates.col.applications')}</th>
                  <th scope="col" className="sm-num">{t('admin.candidates.col.reports')}</th>
                  <th scope="col">{t('admin.candidates.col.joined')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.user_id}>
                    <td>
                      <Link href={`/candidates/${c.user_id}`} className="sm-link">
                        {c.full_name || t('admin.candidates.noName')}
                      </Link>
                      <div className="sm-table__sub">
                        {c.mobile ?? '—'}
                        {c.locality ? ` · ${c.locality}` : ''}
                      </div>
                    </td>
                    <td>
                      <StatusBadge t={t} status={c.account_status} />
                    </td>
                    <td>{c.profile_complete ? t('admin.candidates.complete') : t('admin.candidates.incomplete')}</td>
                    <td className="sm-num">{fmtNumber(c.applications)}</td>
                    <td className="sm-num">{fmtNumber(c.reports_against)}</td>
                    <td>{fmtDate(c.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager t={t} total={total} offset={offset} limit={LIMIT} href={(o) => `/candidates${qs({ q, status, offset: o })}`} />
        </section>
      )}
    </>
  );
}
