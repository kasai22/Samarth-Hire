import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslator } from '@/i18n/server';
import { CompanyForm } from '@/features/company/CompanyForm';
import { saveCompanyProfile } from '@/features/company/actions';
import { getEmployerContext } from '@/server/employer';
import { getLaunchLocalities, getSectors } from '@/server/reference';

export const metadata: Metadata = { title: 'Set up your company' };

/** First-time onboarding: create the company (the creator becomes its owner, D-76). */
export default async function OnboardingPage() {
  const ctx = await getEmployerContext();
  if (ctx.company) redirect('/dashboard');
  const t = await getTranslator();
  const [sectors, localities] = await Promise.all([getSectors(), getLaunchLocalities()]);
  return (
    <>
      <header className="portal-setup__intro">
        <p className="portal-eyebrow">{t('employer.onboarding.step')}</p>
        <h1 className="shell-title">{t('employer.onboarding.title')}</h1>
        <p className="portal-muted">{t('employer.onboarding.body')}</p>
      </header>
      <div className="sm-banner sm-banner--info" role="note">
        <div className="sm-banner__body">{t('employer.onboarding.invitedHint')}</div>
      </div>
      <section className="shell-card portal-pad">
        <CompanyForm
          action={saveCompanyProfile}
          sectors={sectors}
          localities={localities}
          submitLabel={t('employer.onboarding.submit')}
          defaults={{ contactPerson: ctx.fullName, contactEmail: ctx.email, contactPhone: ctx.mobile ?? undefined }}
        />
      </section>
    </>
  );
}
