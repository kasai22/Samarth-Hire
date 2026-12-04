import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { sendMobileOtp, verifyMobileOtp } from '@/features/company/actions';
import { VerifyMobileForm } from '@/features/company/VerifyMobileForm';
import { getEmployerContext } from '@/server/employer';

export const metadata: Metadata = { title: 'Verify your mobile' };

/** Mobile verification (D-77): an OTP confirmed by Supabase Auth; the database records it. */
export default async function VerifyMobilePage() {
  const ctx = await getEmployerContext();
  const t = await getTranslator();
  return (
    <section className="shell-card portal-pad portal-narrow">
      <h1 className="shell-title">{t('employer.mobile.title')}</h1>
      {ctx.mobileVerified ? (
        <div className="sm-col">
          <div className="sm-banner sm-banner--success" role="status">
            <div className="sm-banner__body">{t('employer.mobile.verifiedAs', { mobile: ctx.mobile ?? '' })}</div>
          </div>
          <p className="portal-muted">{t('employer.mobile.changeHint')}</p>
        </div>
      ) : (
        <p className="portal-muted">{t('employer.mobile.body')}</p>
      )}
      <VerifyMobileForm send={sendMobileOtp} verify={verifyMobileOtp} defaultMobile={ctx.mobile ?? undefined} />
      <p>
        <Link className="sm-link" href={ctx.company ? '/company' : '/onboarding'}>
          {t('common.actions.back')}
        </Link>
      </p>
    </section>
  );
}
