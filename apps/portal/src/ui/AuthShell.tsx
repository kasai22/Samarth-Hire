import Image from 'next/image';
import type { ReactNode } from 'react';
import { supabaseConfigured } from '@/lib/env';
import { getTranslator } from '@/i18n/server';

/** Centered card for sign-in, registration and verification screens (employer and admin). */
export async function AuthShell({
  title,
  body,
  children,
  footer,
}: {
  title: string;
  body?: string;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const t = await getTranslator();
  return (
    <main id="main" className="shell-auth">
      <section className="shell-card shell-auth__card portal-auth" aria-labelledby="auth-title">
        <Image
          src="/brand/samarth-logo-lockup.png"
          alt={t('common.appName')}
          width={1662}
          height={523}
          className="portal-auth__brand"
          preload
        />
        <h1 id="auth-title" className="shell-title">
          {title}
        </h1>
        {body ? <p className="portal-muted">{body}</p> : null}
        {!supabaseConfigured() && (
          <div className="sm-banner sm-banner--warning" role="status">
            <div className="sm-banner__body">{t('shell.configRequired')}</div>
          </div>
        )}
        {children}
        {footer ? <div className="portal-auth__footer">{footer}</div> : null}
      </section>
    </main>
  );
}
