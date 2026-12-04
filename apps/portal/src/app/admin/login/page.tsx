import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { LoginForm } from '@/features/auth/LoginForm';
import { AuthShell } from '@/ui/AuthShell';
import { signInAdmin } from '../actions';

export const metadata: Metadata = { title: 'Admin sign in' };

const LINK_ERRORS: Record<string, string> = {
  link_expired: 'auth.errors.linkExpired',
  deactivated: 'admin.auth.deactivated',
};

// Served only on the admin host (public path /login). Invite-only: there is no sign-up. A TOTP code
// is required after the password on every sign-in (/mfa).
export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const t = await getTranslator();
  const { error } = await searchParams;
  return (
    <AuthShell
      title={t('admin.signIn.title')}
      body={t('admin.signIn.body')}
      footer={
        <Link className="sm-link" href="/forgot-password">
          {t('auth.forgot.link')}
        </Link>
      }
    >
      <LoginForm action={signInAdmin} initialError={error ? LINK_ERRORS[error] : undefined} />
    </AuthShell>
  );
}
