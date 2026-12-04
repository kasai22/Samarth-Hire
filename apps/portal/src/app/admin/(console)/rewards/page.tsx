import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { roleHasPermission } from '@samarth/shared';
import { requireAdmin } from '@/server/auth';
import { userClient } from '@/server/supabase';
import { getTranslator } from '@/i18n/server';
import { rupees, type AdminPayout, type AdminReferralFlag } from '@/lib/rewards-admin';
import { EmptyState, PageHeader } from '@/ui/States';
import { NavigatingForm } from '@/features/admin/NavigatingForm';
import { reviewRewards } from './actions';

export const metadata: Metadata = { title: 'Samarth Rewards' };

const when = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kolkata',
});
const fmt = (iso: string | null) => (iso ? when.format(new Date(iso)) : '—');

const DONE = ['approve', 'reject', 'paid', 'clear', 'confirm'] as const;
const ERRORS = [
  'invalid_request',
  'note_required',
  'reference_required',
  'not_found',
  'invalid_state',
  'forbidden',
  'unavailable',
  'unknown',
] as const;

/**
 * Samarth Rewards review (brief §9, D-67, D-74): the payout queue and referrals held by the fraud
 * checks. Payments are made outside Samarth; "Mark paid" only records a confirmed transfer.
 */
export default async function AdminRewardsPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const admin = await requireAdmin();
  if (!roleHasPermission(admin.adminRole, 'rewards.manage')) notFound();
  const t = await getTranslator();
  const { done, error } = await searchParams;
  const supabase = await userClient();
  if (!supabase) {
    return (
      <>
        <PageHeader title={t('admin.rewards.title')} />
        <EmptyState
          icon="rupee"
          title={t('admin.rewards.title')}
          body={t('shell.configRequired')}
        />
      </>
    );
  }
  const [payoutsRes, flagsRes] = await Promise.all([
    supabase.rpc('admin_payout_requests', { p_status: null }),
    supabase.rpc('admin_referral_flags', { p_status: 'open' }),
  ]);
  const payouts = (payoutsRes.data ?? []) as AdminPayout[];
  const flags = (flagsRes.data ?? []) as AdminReferralFlag[];
  const open = payouts.filter((p) => p.status === 'requested' || p.status === 'approved');
  const closed = payouts
    .filter((p) => p.status === 'rejected' || p.status === 'paid')
    .sort((a, b) =>
      (b.reviewed_at ?? b.requested_at).localeCompare(a.reviewed_at ?? a.requested_at),
    )
    .slice(0, 25);
  const loadFailed = Boolean(payoutsRes.error || flagsRes.error);

  return (
    <>
      <PageHeader title={t('admin.rewards.title')} />
      <p className="sm-banner sm-banner--info" role="note">
        <span className="sm-banner__body">{t('admin.rewards.manualNotice')}</span>
      </p>
      {done && (DONE as readonly string[]).includes(done) ? (
        <p className="sm-banner sm-banner--success" role="status">
          <span className="sm-banner__body">
            {t(`admin.rewards.done.${done as (typeof DONE)[number]}`)}
          </span>
        </p>
      ) : null}
      {error ? (
        <p className="sm-banner sm-banner--danger" role="alert">
          <span className="sm-banner__body">
            {t(
              `admin.rewards.errors.${(ERRORS as readonly string[]).includes(error) ? (error as (typeof ERRORS)[number]) : 'unknown'}`,
            )}
          </span>
        </p>
      ) : null}
      {loadFailed ? (
        <p className="sm-banner sm-banner--danger" role="alert">
          <span className="sm-banner__body">{t('admin.rewards.errors.unknown')}</span>
        </p>
      ) : null}

      <section className="shell-card" aria-labelledby="payout-queue">
        <h2 id="payout-queue" className="sm-tablebar__title">
          {t('admin.rewards.queueTitle', { count: open.length })}
        </h2>
        {open.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.rewards.col.candidate')}</th>
                  <th scope="col">{t('admin.rewards.col.amount')}</th>
                  <th scope="col">{t('admin.rewards.col.upi')}</th>
                  <th scope="col">{t('admin.rewards.col.requested')}</th>
                  <th scope="col">{t('admin.rewards.col.status')}</th>
                  <th scope="col">{t('admin.rewards.col.action')}</th>
                </tr>
              </thead>
              <tbody>
                {open.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.full_name ?? '—'}
                      <div className="sm-table__sub">
                        {t('admin.rewards.eligible', { count: p.eligible_referrals })}
                        {p.open_flags
                          ? ` · ${t('admin.rewards.openFlags', { count: p.open_flags })}`
                          : ''}
                      </div>
                    </td>
                    <td className="sm-num">{rupees(p.amount)}</td>
                    <td>{p.upi_id}</td>
                    <td>{fmt(p.requested_at)}</td>
                    <td>
                      <span
                        className={`sm-badge sm-badge--${p.status === 'approved' ? 'active' : 'pending'}`}
                      >
                        {t(`admin.rewards.status.${p.status}`)}
                      </span>
                    </td>
                    <td>
                      {p.status === 'requested' ? (
                        <NavigatingForm action={reviewRewards} className="sm-row">
                          <input type="hidden" name="id" value={p.id} />
                          <label className="sm-field">
                            <span className="sm-field__label">{t('admin.rewards.note')}</span>
                            <input className="sm-input sm-input--md" name="note" maxLength={500} />
                          </label>
                          <button
                            className="sm-btn sm-btn--primary sm-btn--sm"
                            name="intent"
                            value="approve"
                          >
                            {t('admin.rewards.approve')}
                          </button>
                          <button
                            className="sm-btn sm-btn--destructive sm-btn--sm"
                            name="intent"
                            value="reject"
                          >
                            {t('admin.rewards.reject')}
                          </button>
                        </NavigatingForm>
                      ) : (
                        <NavigatingForm action={reviewRewards} className="sm-row">
                          <input type="hidden" name="id" value={p.id} />
                          <label className="sm-field">
                            <span className="sm-field__label">{t('admin.rewards.reference')}</span>
                            <input
                              className="sm-input sm-input--md"
                              name="reference"
                              maxLength={100}
                            />
                          </label>
                          <button
                            className="sm-btn sm-btn--success sm-btn--sm"
                            name="intent"
                            value="paid"
                          >
                            {t('admin.rewards.markPaid')}
                          </button>
                          <label className="sm-field">
                            <span className="sm-field__label">{t('admin.rewards.note')}</span>
                            <input className="sm-input sm-input--md" name="note" maxLength={500} />
                          </label>
                          <button
                            className="sm-btn sm-btn--destructive sm-btn--sm"
                            name="intent"
                            value="reject"
                          >
                            {t('admin.rewards.reject')}
                          </button>
                        </NavigatingForm>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{t('admin.rewards.queueEmpty')}</p>
        )}
      </section>

      <section className="shell-card" aria-labelledby="referral-flags">
        <h2 id="referral-flags" className="sm-tablebar__title">
          {t('admin.rewards.flagsTitle', { count: flags.length })}
        </h2>
        {flags.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.rewards.col.referrer')}</th>
                  <th scope="col">{t('admin.rewards.col.referee')}</th>
                  <th scope="col">{t('admin.rewards.col.reason')}</th>
                  <th scope="col">{t('admin.rewards.col.flagged')}</th>
                  <th scope="col">{t('admin.rewards.col.action')}</th>
                </tr>
              </thead>
              <tbody>
                {flags.map((f) => (
                  <tr key={f.id}>
                    <td>
                      {f.referrer_name ?? '—'}
                      <div className="sm-table__sub">
                        {t('admin.rewards.eligible', { count: f.referrer_eligible })}
                      </div>
                    </td>
                    <td>
                      {f.referee_name ?? '—'}
                      {f.referee_pincode ? (
                        <div className="sm-table__sub">{f.referee_pincode}</div>
                      ) : null}
                    </td>
                    <td>{t(`admin.rewards.flag.${f.kind}`)}</td>
                    <td>{fmt(f.created_at)}</td>
                    <td>
                      <NavigatingForm action={reviewRewards} className="sm-row">
                        <input type="hidden" name="id" value={f.id} />
                        <label className="sm-field">
                          <span className="sm-field__label">{t('admin.rewards.note')}</span>
                          <input
                            className="sm-input sm-input--md"
                            name="note"
                            required
                            maxLength={500}
                          />
                        </label>
                        <button
                          className="sm-btn sm-btn--primary sm-btn--sm"
                          name="intent"
                          value="clear"
                        >
                          {t('admin.rewards.clear')}
                        </button>
                        <button
                          className="sm-btn sm-btn--destructive sm-btn--sm"
                          name="intent"
                          value="confirm"
                        >
                          {t('admin.rewards.confirmFraud')}
                        </button>
                      </NavigatingForm>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{t('admin.rewards.flagsEmpty')}</p>
        )}
      </section>

      <section className="shell-card" aria-labelledby="payout-history">
        <h2 id="payout-history" className="sm-tablebar__title">
          {t('admin.rewards.historyTitle')}
        </h2>
        {closed.length ? (
          <div className="sm-tablewrap">
            <table className="sm-table sm-table--dense">
              <thead>
                <tr>
                  <th scope="col">{t('admin.rewards.col.candidate')}</th>
                  <th scope="col">{t('admin.rewards.col.amount')}</th>
                  <th scope="col">{t('admin.rewards.col.status')}</th>
                  <th scope="col">{t('admin.rewards.col.decided')}</th>
                  <th scope="col">{t('admin.rewards.col.detail')}</th>
                </tr>
              </thead>
              <tbody>
                {closed.map((p) => (
                  <tr key={p.id}>
                    <td>{p.full_name ?? '—'}</td>
                    <td className="sm-num">{rupees(p.amount)}</td>
                    <td>
                      <span
                        className={`sm-badge sm-badge--${p.status === 'paid' ? 'selected' : 'rejected'}`}
                      >
                        {t(`admin.rewards.status.${p.status}`)}
                      </span>
                    </td>
                    <td>{fmt(p.status === 'paid' ? p.paid_at : p.reviewed_at)}</td>
                    <td>{p.status === 'paid' ? p.paid_reference : p.review_note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>{t('admin.rewards.historyEmpty')}</p>
        )}
      </section>
    </>
  );
}
