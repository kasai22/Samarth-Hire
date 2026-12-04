import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { getSessionUser } from '@/server/auth';
import { NewPasswordForm } from '@/features/auth/NewPasswordForm';
import { AuthShell } from '@/ui/AuthShell';
import { updatePassword } from '@/app/(auth)/actions';

export const metadata: Metadata = { title: 'Choose a password' };

/**
 * Reached from an admin invitation or recovery email (/auth/confirm signs in first). After setting
 * the password the admin continues to MFA enrolment or challenge.
 */
export default async function AdminResetPasswordPage() {
  const t = await getTranslator();
  const user = await getSessionUser();
  if (!user || user.kind !== 'admin') {
    return (
      <AuthShell title={t('auth.reset.title')} body={t('auth.errors.linkExpired')}>
        <Link className="sm-btn sm-btn--primary" href="/forgot-password">
          {t('auth.forgot.submit')}
        </Link>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={t('auth.reset.title')} body={t('auth.reset.body')}>
      <NewPasswordForm action={updatePassword} continueHref="/mfa" />
    </AuthShell>
  );
}
