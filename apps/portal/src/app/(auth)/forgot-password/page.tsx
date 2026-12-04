import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { EmailOnlyForm } from '@/features/auth/EmailOnlyForm';
import { AuthShell } from '@/ui/AuthShell';
import { requestPasswordReset } from '../actions';

export const metadata: Metadata = { title: 'Reset your password' };

export default async function ForgotPasswordPage() {
  const t = await getTranslator();
  return (
    <AuthShell
      title={t('auth.forgot.title')}
      body={t('auth.forgot.body')}
      footer={
        <Link className="sm-link" href="/login">
          {t('auth.checkEmail.backToSignIn')}
        </Link>
      }
    >
      <EmailOnlyForm action={requestPasswordReset} submitLabel={t('auth.forgot.submit')} surface="app" />
    </AuthShell>
  );
}
