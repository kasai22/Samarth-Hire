import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { RegisterForm } from '@/features/auth/RegisterForm';
import { getPolicyUrls } from '@/server/settings';
import { AuthShell } from '@/ui/AuthShell';
import { registerEmployer } from '../actions';

export const metadata: Metadata = { title: 'Create an employer account' };

export default async function RegisterPage() {
  const t = await getTranslator();
  const urls = await getPolicyUrls();
  return (
    <AuthShell
      title={t('auth.register.title')}
      body={t('auth.register.body')}
      footer={
        <p>
          {t('auth.register.haveAccount')}{' '}
          <Link className="sm-link" href="/login">
            {t('common.actions.signIn')}
          </Link>
        </p>
      }
    >
      <RegisterForm
        action={registerEmployer}
        termsUrl={urls.employer_terms ?? urls.terms}
        privacyUrl={urls.privacy}
      />
    </AuthShell>
  );
}
