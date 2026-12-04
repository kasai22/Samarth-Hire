import { describe, expect, it, vi } from 'vitest';
import { expoPushSender } from '@/server/adapters/expo-push';
import type { PushMessage, PushSender, PushTicket } from '@/server/adapters/messaging';
import {
  dispatchPush,
  renderPush,
  type ClaimedPush,
  type PushResult,
} from '@/server/push-dispatch';

const APP = '7d4f9c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f';
const row = (over: Partial<ClaimedPush> = {}): ClaimedPush => ({
  id: crypto.randomUUID(),
  template: 'application_shortlisted',
  params: {
    job: 'Delivery partner',
    notification_id: 'n1',
    link: `/application/${APP}`,
    application_id: APP,
  },
  language: 'en',
  tokens: ['ExponentPushToken[a]'],
  ...over,
});
const store = (rows: ClaimedPush[]) => {
  const completed: PushResult[] = [];
  return {
    completed,
    claim: vi.fn(async () => rows),
    complete: vi.fn(async (r: PushResult[]) => void completed.push(...r)),
  };
};
const sender = (fn: (m: PushMessage, i: number) => PushTicket) => {
  const sent: PushMessage[] = [];
  const s: PushSender = {
    name: 'expo',
    async send(messages) {
      sent.push(...messages);
      return messages.map(fn);
    },
  };
  return { s, sent };
};

describe('rendering', () => {
  it('renders in the candidate language with plural counts and rupee amounts', () => {
    expect(renderPush('application_shortlisted', { job: 'Cook' }, 'en')).toEqual({
      title: "You're shortlisted!",
      body: 'The employer shortlisted you for Cook.',
    });
    expect(renderPush('job_alert', { count: 1 }, 'en')!.body).toContain('1 new job matches');
    expect(renderPush('job_alert', { count: 3 }, 'en')!.body).toContain('3 new jobs match');
    expect(renderPush('reward_unlocked', { amount: 100 }, 'te')!.body).toContain('₹100');
    expect(renderPush('reward_unlocked', { amount: 100 }, 'xx')!.title).toBe('Reward unlocked');
    expect(renderPush('no_such_template', {}, 'en')).toBeNull();
  });
});

describe('dispatch', () => {
  it('sends one message per device with ids and a safe link only', async () => {
    const st = store([row({ tokens: ['ExponentPushToken[a]', 'ExponentPushToken[b]'] })]);
    const { s, sent } = sender(() => ({ ok: true }));
    expect(await dispatchPush(st, s)).toEqual({ claimed: 1, sent: 1, skipped: 0, failed: 0 });
    expect(sent).toHaveLength(2);
    expect(sent[0]!.data).toEqual({ notification_id: 'n1', link: `/application/${APP}` });
    expect(st.completed).toEqual([{ id: expect.any(String), status: 'sent', invalid_tokens: [] }]);
  });

  it('skips people without a device, fails unknown templates, and never forwards odd links', async () => {
    const st = store([
      row({ tokens: [] }),
      row({ template: 'nope' }),
      row({ params: { link: 'https://evil.example', notification_id: 'n2' } }),
    ]);
    const { s, sent } = sender(() => ({ ok: true }));
    await dispatchPush(st, s);
    expect(st.completed.map((r) => r.status).sort()).toEqual(['failed', 'sent', 'skipped']);
    expect(sent[0]!.data.link).toBe('/notifications');
  });

  it('retries transient failures and reports dead devices', async () => {
    const st = store([row({ tokens: ['ExponentPushToken[dead]', 'ExponentPushToken[busy]'] })]);
    const { s } = sender((m) =>
      m.to.includes('dead')
        ? { ok: false, error: 'DeviceNotRegistered', retry: false, invalidToken: true }
        : { ok: false, error: 'http_503', retry: true, invalidToken: false },
    );
    await dispatchPush(st, s);
    expect(st.completed[0]).toMatchObject({
      status: 'failed',
      retry: true,
      invalid_tokens: ['ExponentPushToken[dead]'],
    });
  });
});

describe('Expo sender', () => {
  const msg = (to: string): PushMessage => ({ to, title: 't', body: 'b', data: { link: '/jobs' } });

  it('posts to the Expo API and maps tickets', async () => {
    const fetch = vi.fn(async () =>
      Response.json({
        data: [
          { status: 'ok', id: 'x' },
          { status: 'error', details: { error: 'DeviceNotRegistered' } },
          { status: 'error', details: { error: 'MessageRateExceeded' } },
        ],
      }),
    );
    const tickets = await expoPushSender({ accessToken: 'tok', fetch }).send([
      msg('a'),
      msg('b'),
      msg('c'),
    ]);
    expect(tickets).toEqual([
      { ok: true },
      { ok: false, error: 'DeviceNotRegistered', retry: false, invalidToken: true },
      { ok: false, error: 'MessageRateExceeded', retry: true, invalidToken: false },
    ]);
    const [url, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)[0]).toMatchObject({ to: 'a', channelId: 'default' });
  });

  it('treats HTTP and network errors as retryable', async () => {
    const down = vi.fn(async () => new Response('nope', { status: 503 }));
    expect(await expoPushSender({ fetch: down }).send([msg('a')])).toEqual([
      { ok: false, error: 'http_503', retry: true, invalidToken: false },
    ]);
    const offline = vi.fn(async () => {
      throw new Error('offline');
    });
    expect((await expoPushSender({ fetch: offline }).send([msg('a')]))[0]).toMatchObject({
      retry: true,
    });
  });
});
