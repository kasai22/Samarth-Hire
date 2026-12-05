import Image from 'next/image';
import type { ReactNode } from 'react';
import { supabaseConfigured } from '@/lib/env';
import { getTranslator } from '@/i18n/server';

/** Centered sign-in card used by employer and admin auth pages. Forms arrive in slice S1. */
export async function AuthCard({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: ReactNode;
}) {
  const t = await getTranslator();
  return (
    <main id="main" className="shell-auth">
      <section className="shell-card shell-auth__card" aria-labelledby="auth-title">
        <Image
          src="/brand/samarth-logo-lockup.png"
          alt={t('common.appName')}
          width={1662}
          height={523}
          className="shell-auth__brand"
          preload
        />
        <h1 id="auth-title" className="shell-title">
          {title}
        </h1>
        <p>{body}</p>
        {!supabaseConfigured() && (
          <div className="sm-banner sm-banner--warning" role="status">
            <div className="sm-banner__body">{t('shell.configRequired')}</div>
          </div>
        )}
        <p className="sm-empty__body">{t('shell.comingInSlice')}</p>
        {children}
      </section>
    </main>
  );
}
