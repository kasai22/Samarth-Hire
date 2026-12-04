import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { safeNext } from '@/lib/forms';
import { LoginForm } from '@/features/auth/LoginForm';
import { AuthShell } from '@/ui/AuthShell';
import { signInEmployer } from '../actions';

export const metadata: Metadata = { title: 'Sign in' };

const LINK_ERRORS: Record<string, string> = { link_expired: 'auth.errors.linkExpired' };

export default async function EmployerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const t = await getTranslator();
  const { next, error } = await searchParams;
  return (
    <AuthShell
      title={t('employer.signIn.title')}
      body={t('employer.signIn.body')}
      footer={
        <>
          <Link className="sm-link" href="/forgot-password">
            {t('auth.forgot.link')}
          </Link>
          <p>
            {t('auth.register.prompt')}{' '}
            <Link className="sm-link" href="/register">
              {t('auth.register.link')}
            </Link>
          </p>
        </>
      }
    >
      <LoginForm
        action={signInEmployer}
        next={safeNext(next, '/dashboard')}
        initialError={error ? LINK_ERRORS[error] : undefined}
      />
    </AuthShell>
  );
}
