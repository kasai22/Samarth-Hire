import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { isInvitationToken } from '@/lib/team';
import { acceptInvitation } from '@/features/team/actions';
import { AcceptForm } from '@/features/team/TeamForms';
import { getSessionUser } from '@/server/auth';
import { previewInvitation } from '@/server/team';
import { AuthShell } from '@/ui/AuthShell';

export const metadata: Metadata = { title: 'Team invitation', referrer: 'no-referrer' };

/**
 * Invitation link (brief §5). Shows only the company and role; joining needs a signed-in employer
 * account whose confirmed email matches the invitation (checked in the database).
 */
export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslator();
  const preview = isInvitationToken(token) ? await previewInvitation(token) : { ok: false, error: 'invalid' as const };

  if (!preview.ok) {
    return (
      <AuthShell
        title={t('employer.invite.unavailableTitle')}
        body={t(`employer.invite.errors.${preview.error ?? 'invalid'}`)}
        footer={
          <Link className="sm-link" href="/login">
            {t('employer.invite.goToSignIn')}
          </Link>
        }
      />
    );
  }

  const user = await getSessionUser();
  const next = `/invite/${token}`;
  const role = t(`employer.roles.${preview.role!}`);
  return (
    <AuthShell
      title={t('employer.invite.title', { company: preview.company_name! })}
      body={t('employer.invite.body', { role, date: fmtDateTime(preview.expires_at!) })}
    >
      {!user ? (
        <div className="sm-col portal-gap-sm">
          <p className="portal-muted">{t('employer.invite.signInFirst')}</p>
          <Link className="sm-btn sm-btn--primary" href={`/login?next=${encodeURIComponent(next)}`}>
            {t('employer.invite.signIn')}
          </Link>
          <Link className="sm-btn sm-btn--secondary" href="/register">
            {t('employer.invite.register')}
          </Link>
          <p className="portal-muted">{t('employer.invite.registerHint')}</p>
        </div>
      ) : user.kind !== 'employer' ? (
        <div className="sm-banner sm-banner--warning" role="alert">
          <div className="sm-banner__body">{t('employer.invite.errors.notEmployer')}</div>
        </div>
      ) : !preview.email_matches ? (
        <div className="sm-banner sm-banner--warning" role="alert">
          <div className="sm-banner__body">{t('employer.invite.errors.emailMismatch')}</div>
        </div>
      ) : (
        <AcceptForm action={acceptInvitation} hidden={{ token }} label={t('employer.invite.accept')} />
      )}
    </AuthShell>
  );
}
