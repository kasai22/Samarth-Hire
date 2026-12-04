// The only in-app places a notification may open (D-75). Push data is untrusted input: anything that
// is not one of these exact shapes opens the notification list instead.
import type { Href } from 'expo-router';

const APPLICATION =
  /^\/application\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function notificationHref(link: unknown): Href {
  if (typeof link === 'string') {
    const app = APPLICATION.exec(link);
    if (app) return { pathname: '/application/[id]', params: { id: app[1]! } };
    if (link === '/rewards') return '/rewards';
    if (link === '/jobs') return '/jobs';
  }
  return '/notifications';
}
