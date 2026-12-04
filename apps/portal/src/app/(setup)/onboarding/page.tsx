import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { CompanyForm } from '@/features/company/CompanyForm';
import { saveCompanyProfile } from '@/features/company/actions';
import { acceptMyInvitation } from '@/features/team/actions';
import { AcceptForm } from '@/features/team/TeamForms';
import { getEmployerContext } from '@/server/employer';
import { getLaunchLocalities, getSectors } from '@/server/reference';

export const metadata: Metadata = { title: 'Set up your company' };

/**
 * First-time onboarding: join a company that invited this email, or create one (the creator becomes
 * its owner, D-76). A deactivated team member sees why they have no access instead.
 */
export default async function OnboardingPage() {
  const ctx = await getEmployerContext();
  if (ctx.company) redirect('/dashboard');
  const t = await getTranslator();

  if (ctx.memberStatus === 'deactivated') {
    return (
      <section className="shell-card portal-pad" role="alert">
        <h1 className="shell-title">{t('employer.team.deactivatedTitle')}</h1>
        <p className="portal-muted">{t('employer.team.deactivatedBody')}</p>
      </section>
    );
  }

  const [sectors, localities] = await Promise.all([getSectors(), getLaunchLocalities()]);
  return (
    <>
      <header className="portal-setup__intro">
        <p className="portal-eyebrow">{t('employer.onboarding.step')}</p>
        <h1 className="shell-title">{t('employer.onboarding.title')}</h1>
        <p className="portal-muted">{t('employer.onboarding.body')}</p>
      </header>
      {ctx.invitations.length ? (
        <section className="shell-card portal-pad portal-gap" aria-labelledby="invites-title">
          <h2 id="invites-title" className="portal-h2">
            {t('employer.onboarding.invitationsTitle')}
          </h2>
          <ul className="portal-stack">
            {ctx.invitations.map((i) => (
              <li key={i.id} className="portal-spread">
                <div>
                  <strong>{i.company_name}</strong>
                  <div className="portal-muted">
                    {t('employer.onboarding.invitationLine', {
                      role: t(`employer.roles.${i.role}`),
                      date: fmtDateTime(i.expires_at),
                    })}
                  </div>
                </div>
                <AcceptForm
                  action={acceptMyInvitation}
                  hidden={{ invitation: i.id }}
                  label={t('employer.invite.accept')}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="sm-banner sm-banner--info" role="note">
          <div className="sm-banner__body">{t('employer.onboarding.invitedHint')}</div>
        </div>
      )}
      <section className="shell-card portal-pad">
        {ctx.invitations.length ? <h2 className="portal-h2">{t('employer.onboarding.orCreate')}</h2> : null}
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
