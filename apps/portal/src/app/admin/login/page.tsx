import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { AuthCard } from '@/ui/AuthCard';

export const metadata: Metadata = { title: 'Admin sign in' };

// Served only on the admin host (public path /login). Invite-only: there is no sign-up.
export default async function AdminLoginPage() {
  const t = await getTranslator();
  return <AuthCard title={t('admin.signIn.title')} body={t('admin.signIn.body')} />;
}
