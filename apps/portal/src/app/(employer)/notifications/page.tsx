import Link from 'next/link';
import type { Metadata } from 'next';
import { getTranslator } from '@/i18n/server';
import { fmtDateTime } from '@/lib/format';
import { notificationValues, safeNotificationLink } from '@/lib/notifications';
import { markNotificationsRead, openNotification } from '@/features/notifications/actions';
import { getNotifications, NOTIFICATION_PAGE } from '@/server/notifications';
import { getEmployerContext } from '@/server/employer';
import { EmptyState, LoadError, PageHeader } from '@/ui/States';

export const metadata: Metadata = { title: 'Notifications' };
export const dynamic = 'force-dynamic';

type Tx = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean };

/**
 * In-app notifications for the signed-in member (verification, jobs, payments, team). Read state is
 * stored in the database (notifications.read_at), so it follows the member across devices.
 */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  await getEmployerContext();
  const [t, sp] = await Promise.all([getTranslator(), searchParams]);
  const tx = t as unknown as Tx;
  const unreadOnly = sp.view === 'unread';
  const items = await getNotifications(unreadOnly);
  if (!items) return <LoadError title={t('employer.errors.loadTitle')} body={t('employer.errors.loadBody')} />;
  const anyUnread = items.some((n) => !n.read_at);
  const message = (type: string, part: 'title' | 'body', values: Record<string, string | number>) => {
    const key = `notifications.${type}.${part}`;
    return tx.has(key) ? tx(key, values) : part === 'title' ? t('employer.notifications.generic') : '';
  };

  return (
    <>
      <PageHeader title={t('employer.notifications.title')}>
        {anyUnread ? (
          <form action={markNotificationsRead}>
            <input type="hidden" name="all" value="1" />
            <button type="submit" className="sm-btn sm-btn--secondary">
              {t('employer.notifications.markAllRead')}
            </button>
          </form>
        ) : null}
      </PageHeader>
      <nav className="sm-tabs portal-gap" aria-label={t('employer.notifications.filter')}>
        <Link href="/notifications" className="sm-tab" aria-selected={!unreadOnly} aria-current={!unreadOnly ? 'page' : undefined}>
          {t('employer.notifications.all')}
        </Link>
        <Link
          href="/notifications?view=unread"
          className="sm-tab"
          aria-selected={unreadOnly}
          aria-current={unreadOnly ? 'page' : undefined}
        >
          {t('employer.notifications.unread')}
        </Link>
      </nav>

      {items.length === 0 ? (
        <EmptyState
          icon="bell"
          title={unreadOnly ? t('employer.notifications.noneUnreadTitle') : t('employer.notifications.emptyTitle')}
          body={t('employer.notifications.emptyBody')}
        />
      ) : (
        <section className="shell-card portal-gap" aria-label={t('employer.notifications.title')}>
          <ul className="portal-inbox">
            {items.map((n) => {
              const values = notificationValues(n.params);
              const link = safeNotificationLink(n.link);
              const unread = !n.read_at;
              return (
                <li key={n.id} className="portal-inbox__item" data-unread={unread || undefined}>
                  <div className="portal-inbox__text">
                    <p className="portal-inbox__title">
                      {unread ? <span className="sm-visually-hidden">{t('employer.notifications.unreadLabel')} </span> : null}
                      {message(n.type, 'title', values)}
                    </p>
                    <p>{message(n.type, 'body', values)}</p>
                    <p className="portal-muted">{fmtDateTime(n.created_at)}</p>
                  </div>
                  <div className="portal-inbox__actions">
                    {link ? (
                      <form action={openNotification}>
                        <input type="hidden" name="id" value={n.id} />
                        <button type="submit" className="sm-btn sm-btn--secondary sm-btn--sm">
                          {t('employer.notifications.open')}
                        </button>
                      </form>
                    ) : null}
                    {unread ? (
                      <form action={markNotificationsRead}>
                        <input type="hidden" name="id" value={n.id} />
                        <button type="submit" className="sm-btn sm-btn--ghost sm-btn--sm">
                          {t('employer.notifications.markRead')}
                        </button>
                      </form>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          {items.length === NOTIFICATION_PAGE ? (
            <p className="portal-pad portal-muted">{t('employer.notifications.limit', { count: NOTIFICATION_PAGE })}</p>
          ) : null}
        </section>
      )}
    </>
  );
}
