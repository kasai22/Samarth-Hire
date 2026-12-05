'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { parseNotificationIds, safeNotificationLink } from '@/lib/notifications';
import { getEmployerContext } from '@/server/employer';
import { markRead, notificationLink } from '@/server/notifications';

// Inbox writes. Only read_at changes, and RLS limits it to the caller's own rows.

function refresh() {
  revalidatePath('/notifications');
  revalidatePath('/', 'layout');
}

export async function markNotificationsRead(formData: FormData): Promise<void> {
  await getEmployerContext();
  const all = formData.get('all') === '1';
  await markRead(all ? 'all' : parseNotificationIds(formData.getAll('id')));
  refresh();
}

/** Opens a notification: marks it read, then follows its stored in-app link (or stays in the inbox). */
export async function openNotification(formData: FormData): Promise<void> {
  await getEmployerContext();
  const [id] = parseNotificationIds(formData.getAll('id'), 1);
  if (!id) redirect('/notifications');
  const link = safeNotificationLink(await notificationLink(id));
  await markRead([id]);
  refresh();
  redirect(link ?? '/notifications');
}
