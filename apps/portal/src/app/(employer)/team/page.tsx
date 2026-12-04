import { Fragment } from 'react';
import type { Metadata } from 'next';
import { ASSIGNABLE_COMPANY_ROLES, BILLING_ACCESS } from '@samarth/shared';
import { getTranslator } from '@/i18n/server';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  changeMemberRole,
  inviteMember,
  removeMember,
  resendInvitation,
  revokeInvitation,
  setMemberActive,
  setMemberBillingAccess,
  transferOwnership,
} from '@/features/team/actions';
import { InviteForm, RoleForm, RowAction } from '@/features/team/TeamForms';
import { can, requireCompany } from '@/server/employer';
import { getTeam } from '@/server/team';
import { AccessDenied, Badge, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Team' };

/** Company team: members, roles, invitations (brief §5, EMPLOYER team management). */
export default async function TeamPage() {
  const ctx = await requireCompany();
  const t = await getTranslator();
  if (!can(ctx, 'team.view')) {
    return <AccessDenied title={t('employer.denied.title')} body={t('employer.denied.body')} />;
  }
  const team = await getTeam();
  if (!team) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  const manage = can(ctx, 'team.manage');
  const isOwner = ctx.role === 'owner';
  const roles = ASSIGNABLE_COMPANY_ROLES.map((r) => ({ value: r, label: t(`employer.roles.${r}`) }));
  const billingLevels = BILLING_ACCESS.map((a) => ({ value: a, label: t(`employer.team.billingAccess.${a}`) }));
  const activeCount = team.members.filter((m) => m.status === 'active').length;

  return (
    <>
      <PageHeader title={t('employer.team.title')}>
        <span className="portal-muted">{t('employer.team.count', { count: activeCount })}</span>
      </PageHeader>
      <p className="portal-muted portal-gap">{t('employer.team.intro')}</p>

      <div className={manage ? 'portal-grid-2' : undefined}>
        <section className="shell-card" aria-labelledby="members-title">
          <div className="sm-tablebar">
            <h2 id="members-title" className="sm-tablebar__title">
              {t('employer.team.members')}
            </h2>
          </div>
          <div className="sm-tablewrap">
            <table className="sm-table">
              <thead>
                <tr>
                  <th scope="col">{t('employer.team.col.name')}</th>
                  <th scope="col">{t('employer.team.col.role')}</th>
                  <th scope="col">{t('employer.team.col.status')}</th>
                  <th scope="col">{t('employer.team.col.lastSignIn')}</th>
                  {manage ? <th scope="col">{t('employer.team.col.actions')}</th> : null}
                </tr>
              </thead>
              <tbody>
                {team.members.map((m) => {
                  const editable = manage && m.role !== 'owner' && !m.is_me;
                  return (
                    <tr key={m.user_id}>
                      <td>
                        {m.full_name}
                        {m.is_me ? ` (${t('employer.team.you')})` : ''}
                        <div className="sm-table__sub">{m.email}</div>
                      </td>
                      <td>
                        {editable ? (
                          <RoleForm
                            action={changeMemberRole}
                            user={m.user_id}
                            role={m.role}
                            roles={roles}
                            label={t('employer.team.col.role')}
                          />
                        ) : (
                          t(`employer.roles.${m.role}`)
                        )}
                        {m.role === 'hr_admin' && m.status === 'active' ? (
                          isOwner ? (
                            <div className="portal-gap-sm">
                              <RoleForm
                                action={setMemberBillingAccess}
                                user={m.user_id}
                                role={m.billing_access}
                                roles={billingLevels}
                                field="access"
                                label={t('employer.team.billingAccess.label')}
                                submitLabel={t('employer.team.billingAccess.save')}
                              />
                            </div>
                          ) : (
                            <div className="sm-table__sub">
                              {t('employer.team.billingAccess.label')}: {t(`employer.team.billingAccess.${m.billing_access}`)}
                            </div>
                          )
                        ) : null}
                      </td>
                      <td>
                        <Badge tone={m.status === 'active' ? 'active' : 'hidden'}>
                          {t(`employer.team.status.${m.status}`)}
                        </Badge>
                        <div className="sm-table__sub">
                          {t('employer.team.joined', { date: fmtDate(m.joined_at) })}
                        </div>
                      </td>
                      <td>{m.last_sign_in_at ? fmtDateTime(m.last_sign_in_at) : t('employer.team.never')}</td>
                      {manage ? (
                        <td>
                          {editable ? (
                            <div className="portal-actions">
                              <RowAction
                                action={setMemberActive}
                                hidden={{ user: m.user_id, active: m.status === 'active' ? 'false' : 'true' }}
                                label={
                                  m.status === 'active'
                                    ? t('employer.team.deactivate')
                                    : t('employer.team.reactivate')
                                }
                                variant="secondary"
                                confirm={
                                  m.status === 'active'
                                    ? t('employer.team.deactivateConfirm', { name: m.full_name })
                                    : undefined
                                }
                              />
                              {isOwner && m.status === 'active' ? (
                                <RowAction
                                  action={transferOwnership}
                                  hidden={{ user: m.user_id }}
                                  label={t('employer.team.transfer')}
                                  variant="primary"
                                  confirm={t('employer.team.transferConfirm', { name: m.full_name })}
                                />
                              ) : null}
                              <RowAction
                                action={removeMember}
                                hidden={{ user: m.user_id }}
                                label={t('employer.team.remove')}
                                variant="destructive"
                                confirm={t('employer.team.removeConfirm', { name: m.full_name })}
                              />
                            </div>
                          ) : (
                            <span className="portal-muted">—</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {manage ? (
          <section className="shell-card portal-pad" aria-labelledby="invite-title">
            <h2 id="invite-title" className="portal-h2">
              {t('employer.team.inviteTitle')}
            </h2>
            <p className="portal-muted">{t('employer.team.inviteBody')}</p>
            <InviteForm action={inviteMember} roles={roles} />
          </section>
        ) : null}
      </div>

      {manage ? (
        <section className="shell-card portal-gap" aria-labelledby="invitations-title">
          <div className="sm-tablebar">
            <h2 id="invitations-title" className="sm-tablebar__title">
              {t('employer.team.invitations')}
            </h2>
          </div>
          {team.invitations.length === 0 ? (
            <p className="portal-pad portal-muted">{t('employer.team.noInvitations')}</p>
          ) : (
            <div className="sm-tablewrap">
              <table className="sm-table">
                <thead>
                  <tr>
                    <th scope="col">{t('employer.team.col.email')}</th>
                    <th scope="col">{t('employer.team.col.role')}</th>
                    <th scope="col">{t('employer.team.col.status')}</th>
                    <th scope="col">{t('employer.team.col.expires')}</th>
                    <th scope="col">{t('employer.team.col.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {team.invitations.map((i) => (
                    <tr key={i.id}>
                      <td>
                        {i.email}
                        {i.invited_by ? (
                          <div className="sm-table__sub">{t('employer.team.invitedBy', { name: i.invited_by })}</div>
                        ) : null}
                      </td>
                      <td>{t(`employer.roles.${i.role}`)}</td>
                      <td>
                        <Badge tone={i.status === 'pending' ? 'pending' : 'expired'}>
                          {t(`employer.team.inviteStatus.${i.status}`)}
                        </Badge>
                      </td>
                      <td>{fmtDateTime(i.expires_at)}</td>
                      <td>
                        <div className="portal-actions">
                          <RowAction
                            action={resendInvitation}
                            hidden={{ invitation: i.id, role: i.role }}
                            label={t('employer.team.resend')}
                            variant="secondary"
                          />
                          {i.status === 'pending' ? (
                            <RowAction
                              action={revokeInvitation}
                              hidden={{ invitation: i.id }}
                              label={t('employer.team.revoke')}
                              variant="destructive"
                              confirm={t('employer.team.revokeConfirm', { email: i.email })}
                            />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <section className="shell-card portal-pad portal-gap" aria-labelledby="roles-title">
        <h2 id="roles-title" className="portal-h2">
          {t('employer.team.rolesTitle')}
        </h2>
        <dl className="portal-dl">
          {(['owner', ...ASSIGNABLE_COMPANY_ROLES] as const).map((r) => (
            <Fragment key={r}>
              <dt>{t(`employer.roles.${r}`)}</dt>
              <dd>{t(`employer.team.roleDescriptions.${r}`)}</dd>
            </Fragment>
          ))}
        </dl>
      </section>
    </>
  );
}
