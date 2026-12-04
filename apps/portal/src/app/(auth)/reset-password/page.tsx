import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { getSessionUser } from '@/server/auth';
import { NewPasswordForm } from '@/features/auth/NewPasswordForm';
import { AuthShell } from '@/ui/AuthShell';
import { updatePassword } from '../actions';

export const metadata: Metadata = { title: 'Choose a new password' };

/** Reached from the recovery email link (/auth/confirm signs the user in first). */
export default async function ResetPasswordPage() {
  const t = await getTranslator();
  const user = await getSessionUser();
  if (!user) {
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
      <NewPasswordForm action={updatePassword} continueHref="/dashboard" />
    </AuthShell>
  );
}
