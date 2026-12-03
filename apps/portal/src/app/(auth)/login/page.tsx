import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { AuthCard } from '@/ui/AuthCard';

export const metadata: Metadata = { title: 'Sign in' };

export default async function EmployerLoginPage() {
  const t = await getTranslator();
  return <AuthCard title={t('employer.signIn.title')} body={t('employer.signIn.body')} />;
}
