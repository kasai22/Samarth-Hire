// Expo Push API sender (https://docs.expo.dev/push-notifications/sending-notifications/).
// Expo forwards to FCM with the credentials stored in the EAS project; no Firebase key lives here.
import type { PushMessage, PushSender, PushTicket } from './messaging';

const ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const CHUNK = 100; // Expo accepts at most 100 messages per request.

type ExpoTicket =
  | { status: 'ok'; id: string }
  | { status: 'error'; message?: string; details?: { error?: string } };

/** Errors worth retrying later; anything else is final for that message. */
const RETRYABLE = new Set(['MessageRateExceeded', 'ExpoError']);

export function expoPushSender(opts: { accessToken?: string; fetch?: typeof fetch }): PushSender {
  const doFetch = opts.fetch ?? fetch;
  return {
    name: 'expo',
    async send(messages) {
      const tickets: PushTicket[] = [];
      for (let i = 0; i < messages.length; i += CHUNK) {
        const chunk = messages.slice(i, i + CHUNK);
        tickets.push(...(await sendChunk(doFetch, chunk, opts.accessToken)));
      }
      return tickets;
    },
  };
}

async function sendChunk(
  doFetch: typeof fetch,
  chunk: PushMessage[],
  accessToken: string | undefined,
): Promise<PushTicket[]> {
  const transient = (error: string): PushTicket[] =>
    chunk.map(() => ({ ok: false, error, retry: true, invalidToken: false }));
  let res: Response;
  try {
    res = await doFetch(ENDPOINT, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(
        chunk.map((m) => ({
          to: m.to,
          title: m.title,
          body: m.body,
          data: m.data,
          sound: 'default',
          priority: 'high',
          channelId: 'default',
        })),
      ),
    });
  } catch {
    return transient('network_error');
  }
  if (!res.ok) return transient(`http_${res.status}`);
  const json = (await res.json().catch(() => null)) as { data?: ExpoTicket[] } | null;
  const data = json?.data;
  if (!Array.isArray(data) || data.length !== chunk.length) return transient('bad_response');
  return data.map((t) => {
    if (t.status === 'ok') return { ok: true };
    const code = t.details?.error ?? 'unknown';
    return {
      ok: false,
      error: code,
      retry: RETRYABLE.has(code),
      invalidToken: code === 'DeviceNotRegistered',
    };
  });
}
