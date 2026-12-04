import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslator } from '@/i18n/server';
import { MfaChallenge, MfaEnroll } from '@/features/admin/MfaForms';
import { getSessionUser } from '@/server/auth';
import { userClient } from '@/server/supabase';
import { AuthShell } from '@/ui/AuthShell';
import { enrollMfa, verifyMfa } from '../actions';

export const metadata: Metadata = { title: 'Verify sign-in' };

/** TOTP enrolment (first sign-in) or challenge (every sign-in). Admin pages and RLS need aal2. */
export default async function AdminMfaPage() {
  const user = await getSessionUser();
  if (!user || user.kind !== 'admin') redirect('/login');
  if (user.mfa) redirect('/');
  const supabase = await userClient();
  if (!supabase) redirect('/login');
  const t = await getTranslator();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp?.[0];
  return (
    <AuthShell
      title={factor ? t('admin.mfa.challengeTitle') : t('admin.mfa.enrollTitle')}
      body={factor ? t('admin.mfa.challengeBody') : t('admin.mfa.enrollBody')}
      footer={
        <form method="post" action="/logout">
          <button type="submit" className="sm-btn sm-btn--ghost sm-btn--sm">
            {t('common.actions.signOut')}
          </button>
        </form>
      }
    >
      {factor ? (
        <MfaChallenge action={verifyMfa} factorId={factor.id} />
      ) : (
        <MfaEnroll enroll={enrollMfa} verify={verifyMfa} />
      )}
    </AuthShell>
  );
}
