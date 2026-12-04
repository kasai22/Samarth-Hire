import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ASSIGNABLE_ADMIN_ROLES } from '@samarth/shared';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { AdminChangeForm, InviteAdminForm } from '@/features/admin/AdminUserForms';
import { adminCan, getAdminContext } from '@/server/admin';
import { logger } from '@/server/logger';
import { userClient } from '@/server/supabase';
import { Badge, LoadError, PageHeader } from '@/ui/States';
import { changeAdminRole, inviteAdmin, setAdminActive } from './actions';

export const metadata: Metadata = { title: 'Admin users' };

interface AdminRow {
  user_id: string;
  email: string;
  full_name: string | null;
  role: string;
  is_active: boolean;
  created_at: string;
  deactivated_at: string | null;
  last_sign_in_at: string | null;
  password_set: boolean;
  mfa_enrolled: boolean;
  invited_by: string | null;
  is_me: boolean;
}

/** Admin users (admins.manage): invite, change role, deactivate — every change needs a reason. */
export default async function AdminUsersPage() {
  const ctx = await getAdminContext();
  if (!adminCan(ctx, 'admins.manage')) notFound();
  const t = await getTranslator();
  const supabase = await userClient();
  const res = supabase ? await supabase.rpc('admin_users_list') : null;
  if (!res || res.error) {
    logger.error('admin.users_load_failed', { code: res?.error?.code });
    return <LoadError title={t('admin.errors.loadTitle')} body={t('admin.errors.loadBody')} />;
  }
  const admins = res.data as AdminRow[];
  const roles = ASSIGNABLE_ADMIN_ROLES.map((r) => ({ value: r, label: t(`admin.roles.${r}`) }));
  const roleLabel = (r: string) => t(`admin.roles.${r as 'support'}`);

  return (
    <>
      <PageHeader title={t('admin.admins.title')} />
      <p className="portal-muted portal-gap">{t('admin.admins.intro')}</p>
      <div className="portal-grid-2">
        <section className="shell-card" aria-labelledby="admins-title">
          <div className="sm-tablebar">
            <h2 id="admins-title" className="sm-tablebar__title">
              {t('admin.admins.list')}
            </h2>
          </div>
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('admin.admins.col.name')}</th>
                  <th scope="col">{t('admin.admins.col.role')}</th>
                  <th scope="col">{t('admin.admins.col.security')}</th>
                  <th scope="col">{t('admin.admins.col.lastSignIn')}</th>
                  <th scope="col">{t('admin.admins.col.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((a) => (
                  <tr key={a.user_id}>
                    <td>
                      {a.full_name ?? a.email}
                      {a.is_me ? ` (${t('admin.admins.you')})` : ''}
                      <div className="sm-table__sub">{a.email}</div>
                    </td>
                    <td>
                      {roleLabel(a.role)}
                      <div className="sm-table__sub">
                        <Badge tone={a.is_active ? 'active' : 'hidden'}>
                          {a.is_active ? t('admin.admins.active') : t('admin.admins.inactive')}
                        </Badge>
                      </div>
                    </td>
                    <td>
                      <Badge tone={a.mfa_enrolled ? 'active' : 'pending'} icon={a.mfa_enrolled ? 'shield-check' : undefined}>
                        {a.mfa_enrolled ? t('admin.admins.mfaOn') : t('admin.admins.mfaPending')}
                      </Badge>
                    </td>
                    <td>{a.last_sign_in_at ? fmtDateTime(a.last_sign_in_at) : t('admin.admins.never')}</td>
                    <td>
                      {a.is_me ? (
                        <span className="portal-muted">—</span>
                      ) : (
                        <div className="portal-actions">
                          <AdminChangeForm
                            action={changeAdminRole}
                            user={a.user_id}
                            roles={roles}
                            role={a.role}
                            summary={t('admin.admins.changeRole')}
                            label={t('admin.admins.saveRole')}
                          />
                          <AdminChangeForm
                            action={setAdminActive}
                            user={a.user_id}
                            active={!a.is_active}
                            summary={a.is_active ? t('admin.admins.deactivate') : t('admin.admins.reactivate')}
                            label={a.is_active ? t('admin.admins.deactivate') : t('admin.admins.reactivate')}
                            variant={a.is_active ? 'destructive' : 'primary'}
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="shell-card portal-pad" aria-labelledby="invite-admin-title">
          <h2 id="invite-admin-title" className="portal-h2">
            {t('admin.admins.inviteTitle')}
          </h2>
          <p className="portal-muted">{t('admin.admins.inviteBody')}</p>
          <InviteAdminForm action={inviteAdmin} roles={roles} />
        </section>
      </div>
    </>
  );
}
