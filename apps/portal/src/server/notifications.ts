import 'server-only';
import { cache } from 'react';
import type { NotificationRow } from '@/lib/notifications';
import { logger } from './logger';
import { userClient } from './supabase';

// The signed-in user's own notifications. RLS (notifications_own_read / _mark_read) limits every
// query here to rows where user_id = auth.uid(); only read_at is writable.

export const NOTIFICATION_PAGE = 50;

export async function getNotifications(unreadOnly = false): Promise<NotificationRow[] | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  let q = supabase
    .from('notifications')
    .select('id, type, params, link, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(NOTIFICATION_PAGE);
  if (unreadOnly) q = q.is('read_at', null);
  const { data, error } = await q;
  if (error) {
    logger.warn('notifications.list_failed', { code: error.code });
    return null;
  }
  return data as NotificationRow[];
}

/** Unread count for the navigation badge; 0 when it cannot be read (the badge is a convenience). */
export const getUnreadCount = cache(async (): Promise<number> => {
  const supabase = await userClient();
  if (!supabase) return 0;
  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .is('read_at', null);
  return error ? 0 : (count ?? 0);
});

/** Marks the given notifications (or every unread one) as read. Returns false on a database error. */
export async function markRead(ids: string[] | 'all'): Promise<boolean> {
  const supabase = await userClient();
  if (!supabase) return false;
  let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
  if (ids !== 'all') {
    if (ids.length === 0) return true;
    q = q.in('id', ids);
  }
  const { error } = await q;
  if (error) logger.warn('notifications.mark_read_failed', { code: error.code });
  return !error;
}

/** The stored link of one of the caller's notifications (never a link taken from the request). */
export async function notificationLink(id: string): Promise<string | null> {
  const supabase = await userClient();
  if (!supabase) return null;
  const { data } = await supabase.from('notifications').select('link').eq('id', id).maybeSingle();
  return (data?.link as string | null | undefined) ?? null;
}
