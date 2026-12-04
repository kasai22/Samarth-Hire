import Image from 'next/image';
import { getTranslator } from '@/i18n/server';
import { getEmployerContext } from '@/server/employer';

// Employer steps that come before (or outside) the company workspace: company onboarding, mobile
// verification and invitations. Signed-in employer required; a company is not.
export default async function SetupLayout({ children }: { children: React.ReactNode }) {
  await getEmployerContext();
  const t = await getTranslator();
  return (
    <div className="portal-setup">
      <header className="portal-setup__bar">
        <Image
          src="/brand/samarth-logo-horizontal.png"
          alt={t('common.appName')}
          width={659}
          height={192}
          className="portal-setup__logo"
          preload
        />
        <form method="post" action="/logout">
          <button type="submit" className="sm-btn sm-btn--ghost sm-btn--sm">
            {t('common.actions.signOut')}
          </button>
        </form>
      </header>
      <main id="main" className="portal-setup__main">
        {children}
      </main>
    </div>
  );
}
