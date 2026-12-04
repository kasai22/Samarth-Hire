// Notifications (S8, brief §12, D-75): the inbox stored in Supabase, read state, push preferences,
// phone permission, and what happens when a push arrives or is tapped.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import * as api from '@/lib/api';
import { notificationHref } from '@/lib/notification-link';
import * as push from '@/lib/push';
import { APPLICATIONS_KEY } from '@/features/applications/hooks';
import { REWARDS_KEY } from '@/features/rewards/hooks';

export const NOTIFICATIONS_KEY = ['notifications'] as const;
export const PREFS_KEY = ['notification-prefs'] as const;
export const PERMISSION_KEY = ['push-permission'] as const;

export function useNotifications() {
  return useQuery({ queryKey: NOTIFICATIONS_KEY, queryFn: api.fetchNotifications });
}

export function useUnreadCount(): number {
  const q = useNotifications();
  return q.data?.filter((n) => !n.read_at).length ?? 0;
}

/** Marks one (or, without an id, every) notification read; the list updates at once. */
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id?: string) => api.markNotificationsRead(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: NOTIFICATIONS_KEY });
      const now = new Date().toISOString();
      qc.setQueryData<api.AppNotification[]>(NOTIFICATIONS_KEY, (list) =>
        list?.map((n) => (!n.read_at && (!id || n.id === id) ? { ...n, read_at: now } : n)),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}

/** Opens what a notification is about and marks it read. */
export function useOpenNotification() {
  const mark = useMarkRead();
  return (n: Pick<api.AppNotification, 'id' | 'link' | 'read_at'>) => {
    if (!n.read_at) mark.mutate(n.id);
    router.push(notificationHref(n.link));
  };
}

/** "Today" vs "Earlier" by the phone's calendar day. */
export function groupByDay<T extends { created_at: string }>(list: T[], now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return {
    today: list.filter((n) => new Date(n.created_at).getTime() >= start),
    earlier: list.filter((n) => new Date(n.created_at).getTime() < start),
  };
}

export function useNotificationPrefs() {
  return useQuery({ queryKey: PREFS_KEY, queryFn: api.fetchNotificationPrefs });
}

export function useUpdatePrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<api.NotificationPrefs>) => api.updateNotificationPrefs(patch),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: PREFS_KEY });
      const before = qc.getQueryData<api.NotificationPrefs>(PREFS_KEY);
      if (before) qc.setQueryData(PREFS_KEY, { ...before, ...patch });
      return { before };
    },
    onError: (_e, _p, ctx) => {
      if (ctx?.before) qc.setQueryData(PREFS_KEY, ctx.before);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: PREFS_KEY }),
  });
}

/** Phone permission, re-read whenever the app returns to the foreground (e.g. from Settings). */
export function usePushPermission() {
  const qc = useQueryClient();
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void qc.invalidateQueries({ queryKey: PERMISSION_KEY });
    });
    return () => sub.remove();
  }, [qc]);
  return useQuery({ queryKey: PERMISSION_KEY, queryFn: push.getPushPermission, staleTime: 0 });
}

export function useEnablePush() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: push.enablePush,
    onSuccess: (state) => qc.setQueryData(PERMISSION_KEY, state),
  });
}

/**
 * Signed-in lifecycle: keep this phone registered, refresh lists when a push arrives in the
 * foreground, and open the right screen when one is tapped.
 */
export function usePushLifecycle(active: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!active) return;
    void push.syncPushToken();
    return push.subscribePushEvents({
      onReceive: () => {
        void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
        void qc.invalidateQueries({ queryKey: APPLICATIONS_KEY });
        void qc.invalidateQueries({ queryKey: REWARDS_KEY });
      },
      onOpen: (data) => {
        if (data.notification_id) {
          void api.markNotificationsRead(data.notification_id).catch(() => undefined);
        }
        void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
        router.push(notificationHref(data.link));
      },
    });
  }, [active, qc]);
}
