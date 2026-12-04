import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { formatInr } from '@samarth/shared';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { paiseToRupeesInput } from '@/lib/admin-packages';
import { CreditPolicyForm, PackageForm } from '@/features/admin/PackageForms';
import { adminCan, getAdminContext } from '@/server/admin';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';
import { Badge, LoadError, PageHeader } from '@/ui/States';
import { updateCreditPolicy, updatePackage } from './actions';

export const metadata: Metadata = { title: 'Price list' };

interface PackageRow {
  id: string;
  code: string;
  kind: 'single_post' | 'featured_addon' | 'bundle' | 'candidate_database';
  name_en: string;
  name_te: string | null;
  description_en: string | null;
  description_te: string | null;
  price_paise: number;
  tax_rate_bps: number;
  validity_days: number | null;
  featured_days: number | null;
  credits: number | null;
  is_active: boolean;
  is_purchasable: boolean;
  updated_at: string;
}

type Policy = { status?: string; enforce?: boolean; allowed?: boolean; automatic?: boolean; months?: number; reminder_days?: number[] };

/** Configurable price list and credit policies (packages.manage edits; payments.read views). */
export default async function PackagesPage() {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'packages.manage') && !adminCan(ctx, 'payments.read')) notFound();
  const t = await getTranslator();
  const supabase = await userClient();
  const res = supabase ? await supabase.rpc('admin_packages') : null;
  if (!res || res.error) {
    logger.error('admin.packages_load_failed', { code: res?.error?.code });
    return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  }
  const data = res.data as { packages: PackageRow[]; policies: Record<string, Policy | number>; can_manage: boolean };
  const policy = (k: string) => (data.policies[k] ?? {}) as Policy;
  const expiry = policy('credits.expiry_policy');
  const s = (v: number | null) => (v === null || v === undefined ? '' : String(v));

  return (
    <>
      <PageHeader title={t('admin.packages.title')} />
      <p className="portal-muted portal-gap">{t('admin.packages.intro')}</p>

      <section className="shell-card portal-pad portal-gap" aria-labelledby="policies-title">
        <h2 id="policies-title" className="portal-h2">
          {t('admin.packages.policiesTitle')}
        </h2>
        <dl className="portal-dl">
          <dt>{t('admin.packages.policy.expiry')}</dt>
          <dd>
            <Badge tone="active">{t('admin.packages.approved')}</Badge>{' '}
            {expiry.enforce
              ? t('admin.packages.policy.expiryMonths', { months: expiry.months ?? 12 })
              : t('admin.packages.policy.expiryOff')}
          </dd>
          <dt>{t('admin.packages.policy.reminders')}</dt>
          <dd>{(expiry.reminder_days ?? [30, 7]).join(' / ')}</dd>
          <dt>{t('admin.packages.policy.transfer')}</dt>
          <dd>
            <Badge tone="active">{t('admin.packages.approved')}</Badge> {t('admin.packages.policy.transferOff')}
          </dd>
          <dt>{t('admin.packages.policy.refund')}</dt>
          <dd>
            <Badge tone="active">{t('admin.packages.approved')}</Badge> {t('admin.packages.policy.refundManual')}
          </dd>
        </dl>
        <p className="portal-muted">{t('admin.packages.policiesNote')}</p>
        <CreditPolicyForm
          action={updateCreditPolicy}
          months={expiry.months ?? 12}
          reminderDays={expiry.reminder_days ?? [30, 7]}
          canManage={data.can_manage}
        />
      </section>

      <div className="portal-grid-2">
        {data.packages.map((p) => (
          <section key={p.id} className="shell-card portal-pad" aria-labelledby={`pkg-${p.code}`}>
            <div className="portal-section-head">
              <h2 id={`pkg-${p.code}`} className="portal-h2">
                {p.name_en}
              </h2>
              <Badge tone={p.is_purchasable ? 'active' : 'hidden'}>
                {p.is_purchasable ? t('admin.packages.onSale') : t('admin.packages.notOnSale')}
              </Badge>
            </div>
            <p className="portal-muted">
              {p.kind === 'candidate_database'
                ? t('admin.packages.comingSoon')
                : t('admin.packages.summary', {
                    price: formatInr(Number(p.price_paise)),
                    gst: p.tax_rate_bps / 100,
                  })}{' '}
              · {t('admin.packages.updated', { at: fmtDateTime(p.updated_at) })}
            </p>
            <PackageForm
              action={updatePackage}
              canManage={data.can_manage}
              pkg={{
                id: p.id,
                kind: p.kind,
                nameEn: p.name_en,
                nameTe: p.name_te ?? '',
                descriptionEn: p.description_en ?? '',
                descriptionTe: p.description_te ?? '',
                price: paiseToRupeesInput(Number(p.price_paise)),
                gst: String(p.tax_rate_bps / 100),
                validityDays: s(p.validity_days),
                featuredDays: s(p.featured_days),
                credits: s(p.credits),
                isActive: p.is_active,
                isPurchasable: p.is_purchasable,
              }}
            />
          </section>
        ))}
      </div>
    </>
  );
}
