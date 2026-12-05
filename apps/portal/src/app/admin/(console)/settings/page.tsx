import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { fmtDateTime } from '@/lib/format';
import { OpBanner, ReasonField } from '@/features/admin/console';
import { NavigatingForm } from '@/features/admin/NavigatingForm';
import { adminCan, getAdminContext } from '@/server/admin';
import { adminRead, adminT } from '@/server/admin-data';
import { LoadError, PageHeader } from '@/ui/States';
import { updateSetting } from '../ops-actions';

export const metadata: Metadata = { title: 'Settings' };
export const dynamic = 'force-dynamic';

type Setting = { value: Record<string, string | null>; description: string | null; updated_at: string };

const GROUPS = [
  { key: 'policy.urls', id: 'policy', fields: ['privacy', 'terms', 'employer_terms', 'refunds', 'referral_terms'], type: 'url' },
  { key: 'support.contact', id: 'support', fields: ['email', 'phone', 'hours'], type: 'text' },
] as const;

/**
 * Operator settings that change without a release (content.manage): policy links shown in the apps
 * and the support contact. Every change needs a reason and is audited with its old value.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'content.manage')) notFound();
  const [t, sp] = await Promise.all([adminT(), searchParams]);
  const res = await adminRead<Record<string, Setting>>('admin_settings');
  if (res.error !== undefined) return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;

  return (
    <>
      <PageHeader title={t('admin.settings.title')} />
      <p className="portal-muted portal-gap">{t('admin.settings.intro')}</p>
      <OpBanner t={t} done={sp.done} error={sp.error} />
      {GROUPS.map((g) => {
        const current = res.data[g.key];
        const v = current?.value ?? {};
        return (
          <section key={g.key} className="shell-card portal-pad portal-gap" aria-labelledby={`set-${g.id}`}>
            <h2 id={`set-${g.id}`} className="portal-h2">
              {t(`admin.settings.${g.id}.title`)}
            </h2>
            <p className="portal-muted">
              {t(`admin.settings.${g.id}.help`)}{' '}
              {current ? t('admin.settings.updated', { at: fmtDateTime(current.updated_at), status: v.status ?? '—' }) : t('admin.settings.notSet')}
            </p>
            <NavigatingForm action={updateSetting} className="portal-form sm-col portal-gap-sm">
              <input type="hidden" name="key" value={g.key} />
              {g.fields.map((f) => (
                <div key={f} className="sm-field portal-field--wide">
                  <label className="sm-field__label" htmlFor={`set-${g.id}-${f}`}>
                    {t(`admin.settings.${g.id}.${f}`)}
                  </label>
                  <input
                    id={`set-${g.id}-${f}`}
                    name={f}
                    type={g.type === 'url' ? 'url' : f === 'email' ? 'email' : f === 'phone' ? 'tel' : 'text'}
                    className="sm-input sm-input--md"
                    defaultValue={v[f] ?? ''}
                    maxLength={300}
                    pattern={g.type === 'url' ? 'https://.+' : undefined}
                    placeholder={g.type === 'url' ? 'https://' : undefined}
                  />
                </div>
              ))}
              <ReasonField id={`set-${g.id}-reason`} label={t('admin.reason')} helper={t('admin.settings.reasonHelp')} rows={2} />
              <div className="portal-form__actions">
                <button type="submit" className="sm-btn sm-btn--primary sm-btn--sm">
                  {t('admin.settings.save')}
                </button>
              </div>
            </NavigatingForm>
          </section>
        );
      })}
    </>
  );
}
