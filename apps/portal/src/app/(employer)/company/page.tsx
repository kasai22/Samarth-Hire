import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import {
  canSubmitVerification,
  showsVerifiedBadge,
  VERIFICATION_BADGE,
  verificationDisplay,
} from '@/lib/verification';
import { CompanyForm } from '@/features/company/CompanyForm';
import { LogoForm, VerificationForm } from '@/features/company/SmallForms';
import { saveCompanyProfile, submitVerification, uploadCompanyLogo } from '@/features/company/actions';
import { can, logoUrl, requireCompany } from '@/server/employer';
import { getLaunchLocalities, getSectors } from '@/server/reference';
import { userClient } from '@/server/supabase';
import { AccessDenied, Badge, PageHeader } from '@/ui/States';
import { Icon } from '@/ui/Icon';

export const metadata: Metadata = { title: 'Company profile' };

interface HistoryRow {
  from: string | null;
  to: string;
  note: string | null;
  actor_kind: string;
  at: string;
}

/** Company profile, logo, mobile status and verification (EMPLOYER-004/005, brief §4). */
export default async function CompanyPage({
  searchParams,
}: {
  searchParams: Promise<{ mobile?: string }>;
}) {
  const ctx = await requireCompany();
  const t = await getTranslator();
  if (!can(ctx, 'company.view')) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const { mobile } = await searchParams;
  const supabase = await userClient();
  const [sectors, localities, history] = await Promise.all([
    getSectors(),
    getLaunchLocalities(),
    supabase?.rpc('company_verification_history').then((r) => (r.data ?? []) as HistoryRow[]) ?? [],
  ]);
  const c = ctx.company;
  const manage = can(ctx, 'company.manage');
  const display = verificationDisplay(c.verification_state, c.account_status);
  const logo = logoUrl(c.logo_path);

  return (
    <>
      <PageHeader title={t('employer.company.title')}>
        <Badge
          tone={VERIFICATION_BADGE[display]}
          icon={showsVerifiedBadge(c.verification_state, c.account_status) ? 'shield-check' : undefined}
        >
          {t(`employer.verification.state.${display}`)}
        </Badge>
      </PageHeader>
      {mobile === 'verified' ? (
        <div className="sm-banner sm-banner--success portal-gap" role="status">
          <div className="sm-banner__body">{t('employer.mobile.verifiedBanner')}</div>
        </div>
      ) : null}

      <div className="portal-grid-2">
        <section className="shell-card portal-pad" aria-labelledby="verify-title">
          <h2 id="verify-title" className="portal-h2">
            {t('employer.verification.title')}
          </h2>
          <p className="portal-muted">{t(`employer.verification.explain.${display}`)}</p>
          <p className="portal-muted">{t('employer.verification.notRequired')}</p>
          {!ctx.mobileVerified ? (
            <div className="sm-banner sm-banner--warning" role="note">
              <div className="sm-banner__body">
                {t('employer.mobile.requiredForVerification')}{' '}
                <Link className="sm-link" href="/verify-mobile">
                  {t('employer.mobile.verifyNow')}
                </Link>
              </div>
            </div>
          ) : null}
          {manage && ctx.mobileVerified && display !== 'suspended' && canSubmitVerification(c.verification_state) ? (
            <VerificationForm action={submitVerification} />
          ) : null}
          {history.length ? (
            <>
              <h3 className="portal-h3">{t('employer.verification.history')}</h3>
              <ol className="portal-history">
                {history.map((h, i) => (
                  <li key={`${h.at}-${i}`}>
                    <span className="portal-history__when">{fmtDateTime(h.at)}</span>
                    <span>
                      {t(`employer.verification.state.${h.to as 'pending'}`)}
                      {h.note ? ` — ${h.note}` : ''}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </section>

        <section className="shell-card portal-pad" aria-labelledby="account-title">
          <h2 id="account-title" className="portal-h2">
            {t('employer.company.yourLogin')}
          </h2>
          <dl className="portal-dl">
            <dt>{t('auth.fields.fullName')}</dt>
            <dd>{ctx.fullName}</dd>
            <dt>{t('auth.fields.email')}</dt>
            <dd>
              {ctx.email}{' '}
              {ctx.emailVerified ? <Badge tone="active">{t('employer.company.verified')}</Badge> : null}
            </dd>
            <dt>{t('auth.fields.mobile')}</dt>
            <dd>
              {ctx.mobile ?? '—'}{' '}
              {ctx.mobileVerified ? (
                <Badge tone="active">{t('employer.company.verified')}</Badge>
              ) : (
                <Link className="sm-link" href="/verify-mobile">
                  {t('employer.mobile.verifyNow')}
                </Link>
              )}
            </dd>
          </dl>
          <h3 className="portal-h3">{t('employer.company.logo')}</h3>
          <div className="portal-logo">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- public bucket URL, user content
              <img src={logo} alt={t('employer.company.logoAlt', { name: c.name })} />
            ) : (
              <span className="sm-avatar sm-avatar--company sm-avatar--lg" aria-hidden="true">
                <Icon name="briefcase" />
              </span>
            )}
          </div>
          {manage ? <LogoForm action={uploadCompanyLogo} /> : null}
        </section>
      </div>

      <section className="shell-card portal-pad portal-gap" aria-labelledby="profile-title">
        <h2 id="profile-title" className="portal-h2">
          {t('employer.company.profileTitle')}
        </h2>
        {!manage ? <p className="portal-muted">{t('employer.company.readOnly')}</p> : null}
        <CompanyForm
          action={saveCompanyProfile}
          sectors={sectors}
          localities={localities}
          submitLabel={t('common.actions.saveChanges')}
          readOnly={!manage}
          defaults={{
            name: c.name,
            legalName: c.legal_name,
            sectorId: c.sector_id,
            description: c.description,
            website: c.website,
            addressLine: c.address_line,
            localityId: c.locality_id,
            pincode: c.pincode,
            contactPerson: c.contact_person,
            contactEmail: c.contact_email,
            contactPhone: c.contact_phone,
            registrationType: c.registration_type,
            registrationNumber: c.registration_number,
            gstin: c.gstin,
          }}
        />
      </section>
    </>
  );
}
