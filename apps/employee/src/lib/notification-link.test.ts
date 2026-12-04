import { notificationHref } from './notification-link';

const ID = '7d4f9c1e-2b3a-4c5d-8e9f-0a1b2c3d4e5f';

describe('notificationHref', () => {
  it('opens the application, rewards or jobs a notification is about', () => {
    expect(notificationHref(`/application/${ID}`)).toEqual({
      pathname: '/application/[id]',
      params: { id: ID },
    });
    expect(notificationHref('/rewards')).toBe('/rewards');
    expect(notificationHref('/jobs')).toBe('/jobs');
  });

  it('sends anything unexpected to the notification list', () => {
    for (const link of [
      null,
      42,
      '',
      'https://example.com',
      '/application/not-a-uuid',
      `/application/${ID}/../../account`,
      '/account',
    ]) {
      expect(notificationHref(link)).toBe('/notifications');
    }
  });
});
