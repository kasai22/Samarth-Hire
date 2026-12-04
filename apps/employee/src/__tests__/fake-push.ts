// In-memory stand-in for src/lib/push.ts (the expo-notifications boundary) used by app-shell tests.
import type * as Real from '@/lib/push';

import { db } from './fake-api';

export const pushState = {
  permission: 'undetermined' as Real.PushPermission,
  /** What the phone's permission prompt answers. */
  answer: 'granted' as Real.PushPermission,
  handlers: null as null | Parameters<typeof Real.subscribePushEvents>[0],
};

export function __resetPush() {
  pushState.permission = 'undetermined';
  pushState.answer = 'granted';
  pushState.handlers = null;
}

export async function getPushPermission(): Promise<Real.PushPermission> {
  return pushState.permission;
}
export async function syncPushToken(): Promise<boolean> {
  if (pushState.permission !== 'granted') return false;
  db.calls.push('syncPushToken');
  return true;
}
export async function enablePush(): Promise<Real.PushPermission> {
  db.calls.push('enablePush');
  if (pushState.permission === 'undetermined') pushState.permission = pushState.answer;
  return pushState.permission;
}
export async function disablePushOnThisDevice(): Promise<void> {
  db.calls.push('disablePushOnThisDevice');
}
export function openPushSettings(): void {
  db.calls.push('openPushSettings');
}
export function subscribePushEvents(handlers: NonNullable<typeof pushState.handlers>) {
  pushState.handlers = handlers;
  return () => {
    if (pushState.handlers === handlers) pushState.handlers = null;
  };
}
