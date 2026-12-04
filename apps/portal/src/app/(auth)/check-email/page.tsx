import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { EmailOnlyForm } from '@/features/auth/EmailOnlyForm';
import { AuthShell } from '@/ui/AuthShell';
import { resendConfirmation } from '../actions';

export const metadata: Metadata = { title: 'Check your email' };

/** After registration (EMPLOYER-002). Same page whether or not the address was new. */
export default async function CheckEmailPage() {
  const t = await getTranslator();
  return (
    <AuthShell
      title={t('auth.checkEmail.title')}
      body={t('auth.checkEmail.body')}
      footer={
        <Link className="sm-link" href="/login">
          {t('auth.checkEmail.backToSignIn')}
        </Link>
      }
    >
      <p className="portal-muted">{t('auth.checkEmail.resendPrompt')}</p>
      <EmailOnlyForm action={resendConfirmation} submitLabel={t('auth.checkEmail.resend')} />
    </AuthShell>
  );
}
