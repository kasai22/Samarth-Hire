// Android push (S8, D-75) through expo-notifications and Expo Push. Everything that touches the native
// module lives here, so screens and tests depend on this small surface only. Pushes carry a
// notification id and an in-app link; the text is rendered on the server in the user's language.
import { requireOptionalNativeModule } from 'expo';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Storage as KvStore } from 'expo-sqlite/kv-store';
import { Linking, Platform } from 'react-native';

import * as api from '@/lib/api';

export type PushPermission = 'granted' | 'undetermined' | 'denied' | 'unavailable';
export type PushData = { notification_id?: string; link?: string };

const TOKEN_KEY = 'samarth.push_token';
const CHANNEL = 'default'; // the dispatcher sends to this channel id

type NotificationsModule = typeof import('expo-notifications');
let loaded: NotificationsModule | null | undefined;

/**
 * expo-notifications, or null when this binary was built without it (Expo Go, or a development
 * build older than S8). Loading it there throws "Cannot find native module", which would take the
 * whole app down; without it the app works and push reports "unavailable" until a rebuild.
 */
function notificationsModule(): NotificationsModule | null {
  if (loaded !== undefined) return loaded;
  loaded = requireOptionalNativeModule('ExpoPushTokenManager')
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded only when the native side exists
      (require('expo-notifications') as NotificationsModule)
    : null;
  loaded?.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  return loaded;
}

async function ensureChannel(Notifications: NotificationsModule): Promise<void> {
  if (Platform.OS !== 'android') return;
  // Android 13+ shows the permission prompt only once a channel exists.
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Samarth Hire',
    importance: Notifications.AndroidImportance.HIGH,
  });
}

export async function getPushPermission(): Promise<PushPermission> {
  const Notifications = notificationsModule();
  if (!Notifications || !Device.isDevice) return 'unavailable';
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return 'granted';
  return p.canAskAgain ? 'undetermined' : 'denied';
}

function projectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/** Registers this phone for pushes when permission is granted. False when it cannot (no FCM, offline). */
export async function syncPushToken(): Promise<boolean> {
  const Notifications = notificationsModule();
  if (!Notifications || (await getPushPermission()) !== 'granted') return false;
  try {
    await ensureChannel(Notifications);
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
    await api.registerPushToken(token, Constants.expoConfig?.version ?? 'unknown');
    KvStore.setItemSync(TOKEN_KEY, token);
    return true;
  } catch {
    return false;
  }
}

/** Asks for permission (once Android allows it) and registers the phone. */
export async function enablePush(): Promise<PushPermission> {
  const Notifications = notificationsModule();
  let state = await getPushPermission();
  if (Notifications && state === 'undetermined') {
    await ensureChannel(Notifications);
    await Notifications.requestPermissionsAsync();
    state = await getPushPermission();
  }
  if (state === 'granted' && !(await syncPushToken())) return 'unavailable';
  return state;
}

/** Sign-out: this phone stops receiving the user's pushes. Never blocks signing out. */
export async function disablePushOnThisDevice(): Promise<void> {
  const token = KvStore.getItemSync(TOKEN_KEY);
  if (!token) return;
  KvStore.setItemSync(TOKEN_KEY, '');
  await api.unregisterPushToken(token).catch(() => undefined);
}

export function openPushSettings(): void {
  void Linking.openSettings();
}

/**
 * Foreground receipt and taps (including the tap that cold-started the app). Returns unsubscribe.
 */
export function subscribePushEvents(handlers: {
  onReceive: () => void;
  onOpen: (data: PushData) => void;
}): () => void {
  const Notifications = notificationsModule();
  if (!Notifications) return () => undefined;
  const received = Notifications.addNotificationReceivedListener(() => handlers.onReceive());
  const opened = Notifications.addNotificationResponseReceivedListener((r) => {
    handlers.onOpen(r.notification.request.content.data as PushData);
    void Notifications.clearLastNotificationResponseAsync();
  });
  void Notifications.getLastNotificationResponseAsync().then((r) => {
    if (!r) return;
    handlers.onOpen(r.notification.request.content.data as PushData);
    void Notifications.clearLastNotificationResponseAsync();
  });
  return () => {
    received.remove();
    opened.remove();
  };
}
