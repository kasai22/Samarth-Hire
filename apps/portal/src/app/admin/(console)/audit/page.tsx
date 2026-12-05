import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fmtDateTime } from '@/lib/format';
import { FilterSelect, FilterText, qs } from '@/features/admin/console';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

const LIMIT = 50;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

interface Entry {
  id: number;
  at: string;
  actor_id: string | null;
  actor_kind: string | null;
  actor_role: string | null;
  actor_label: string | null;
  action: string;
  category: string;
  target_type: string | null;
  target_id: string | null;
  before: unknown;
  after: unknown;
  request_id: string | null;
}

/** An India calendar day (YYYY-MM-DD) → its start as an ISO instant; `next` gives the following day. */
function istDayStart(day: string, next = false): string | null {
  if (!DAY.test(day)) return null;
  const d = new Date(`${day}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return null;
  if (next) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

const clip = (v: string | undefined, n: number) => (v ?? '').trim().slice(0, n) || undefined;

/** Read-only audit log with filters and keyset paging (audit.read). Nothing here can change it. */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    actor?: string;
    action?: string;
    target_type?: string;
    target_id?: string;
    category?: string;
    before?: string;
  }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'audit.read')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const f = {
    from: DAY.test(sp.from ?? '') ? sp.from : undefined,
    to: DAY.test(sp.to ?? '') ? sp.to : undefined,
    actor: clip(sp.actor, 120),
    action: clip(sp.action, 80),
    target_type: clip(sp.target_type, 60),
    target_id: clip(sp.target_id, 120),
    category: clip(sp.category, 40),
  };
  const before = /^\d{1,18}$/.test(sp.before ?? '') ? Number(sp.before) : undefined;
  const [res, cats] = await Promise.all([
    adminRead<{ items: Entry[]; next_before: number | null }>('admin_audit_log', {
      p_from: f.from ? istDayStart(f.from) : null,
      p_to: f.to ? istDayStart(f.to, true) : null,
      p_actor: f.actor ?? null,
      p_action: f.action ?? null,
      p_target_type: f.target_type ?? null,
      p_target_id: f.target_id ?? null,
      p_category: f.category ?? null,
      p_before: before ?? null,
      p_limit: LIMIT,
    }),
    adminRead<string[]>('admin_audit_categories'),
  ]);
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  const { items, next_before } = res.data;
  const categories = cats.data ?? [];

  return (
    <>
      <PageHeader title={t('admin.audit.title')} />
      <p className="portal-muted portal-gap">{t('admin.audit.intro')}</p>
      <form className="portal-filters portal-gap" action="/audit" method="get" role="search">
        <FilterText id="a-from" name="from" type="date" label={t('admin.audit.from')} value={f.from} />
        <FilterText id="a-to" name="to" type="date" label={t('admin.audit.to')} value={f.to} />
        <FilterText id="a-actor" name="actor" label={t('admin.audit.actor')} value={f.actor} placeholder={t('admin.audit.actorHint')} />
        <FilterText id="a-action" name="action" label={t('admin.audit.action')} value={f.action} placeholder="job.suspend" />
        <FilterSelect
          id="a-cat"
          name="category"
          label={t('admin.audit.category')}
          any={t('admin.common.any')}
          value={f.category}
          options={categories.map((c) => ({ value: c, label: c }))}
        />
        <FilterText id="a-tt" name="target_type" label={t('admin.audit.entity')} value={f.target_type} placeholder="jobs" />
        <FilterText id="a-tid" name="target_id" label={t('admin.audit.entityId')} value={f.target_id} />
        <div className="portal-form__actions">
          <button type="submit" className="sm-btn sm-btn--primary sm-btn--sm">
            {t('admin.common.apply')}
          </button>
          <Link href="/audit" className="sm-btn sm-btn--ghost sm-btn--sm">
            {t('admin.common.reset')}
          </Link>
        </div>
      </form>
      {items.length === 0 ? (
        <EmptyState icon="eye-off" title={t('admin.audit.emptyTitle')} body={t('admin.common.emptyFiltered')} />
      ) : (
        <section className="shell-card">
          <div className="sm-tablewrap">
            <table className="sm-table sm-table--dense">
              <thead>
                <tr>
                  <th scope="col">{t('admin.audit.when')}</th>
                  <th scope="col">{t('admin.audit.actor')}</th>
                  <th scope="col">{t('admin.audit.action')}</th>
                  <th scope="col">{t('admin.audit.entity')}</th>
                  <th scope="col">{t('admin.audit.change')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((e) => (
                  <tr key={e.id}>
                    <td>{fmtDateTime(e.at)}</td>
                    <td>
                      {e.actor_label ?? '—'}
                      <div className="sm-table__sub">{[e.actor_kind, e.actor_role].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td>
                      <code>{e.action}</code>
                    </td>
                    <td>
                      {e.target_type ?? '—'}
                      {e.target_id ? (
                        <div className="sm-table__sub">
                          <Link href={`/audit${qs({ target_type: e.target_type ?? undefined, target_id: e.target_id })}`} className="sm-link">
                            {e.target_id}
                          </Link>
                        </div>
                      ) : null}
                    </td>
                    <td>
                      {e.before || e.after ? (
                        <details>
                          <summary className="sm-link">{t('admin.audit.show')}</summary>
                          {e.before ? (
                            <>
                              <p className="sm-table__sub">{t('admin.audit.before')}</p>
                              <pre className="portal-prewrap">{JSON.stringify(e.before, null, 2)}</pre>
                            </>
                          ) : null}
                          {e.after ? (
                            <>
                              <p className="sm-table__sub">{t('admin.audit.after')}</p>
                              <pre className="portal-prewrap">{JSON.stringify(e.after, null, 2)}</pre>
                            </>
                          ) : null}
                        </details>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav className="portal-spread portal-pad" aria-label={t('admin.common.pages')}>
            <span className="portal-muted">{t('admin.audit.count', { count: items.length })}</span>
            <span className="portal-actions">
              {before ? (
                <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={`/audit${qs(f)}`}>
                  {t('admin.audit.newest')}
                </Link>
              ) : null}
              {next_before ? (
                <Link className="sm-btn sm-btn--secondary sm-btn--sm" href={`/audit${qs({ ...f, before: next_before })}`}>
                  {t('admin.audit.older')}
                </Link>
              ) : null}
            </span>
          </nav>
        </section>
      )}
    </>
  );
}
