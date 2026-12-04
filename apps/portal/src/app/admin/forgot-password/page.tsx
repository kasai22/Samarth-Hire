import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { EmailOnlyForm } from '@/features/auth/EmailOnlyForm';
import { AuthShell } from '@/ui/AuthShell';
import { requestPasswordReset } from '@/app/(auth)/actions';

export const metadata: Metadata = { title: 'Reset your password' };

/** Admin host password reset: the recovery link returns to the admin host (D-90). */
export default async function AdminForgotPasswordPage() {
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
      <EmailOnlyForm action={requestPasswordReset} submitLabel={t('auth.forgot.submit')} surface="admin" />
    </AuthShell>
  );
}
