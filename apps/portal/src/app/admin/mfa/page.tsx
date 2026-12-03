import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { AuthCard } from '@/ui/AuthCard';

export const metadata: Metadata = { title: 'Verify sign-in' };

// TOTP enrolment / challenge (slice S1). Admin pages and admin RLS both require an aal2 session.
export default async function AdminMfaPage() {
  const t = await getTranslator();
  return <AuthCard title={t('admin.signIn.title')} body={t('admin.signIn.body')} />;
}
