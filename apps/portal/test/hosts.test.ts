import { describe, expect, it } from 'vitest';
import { authCookieName, routeFor, surfaceForHost } from '@/lib/hosts';

const ADMIN = 'http://admin.localhost:3000';

describe('surfaceForHost', () => {
  it('recognises the admin host with or without port, case-insensitively', () => {
    expect(surfaceForHost('admin.localhost:3000', ADMIN)).toBe('admin');
    expect(surfaceForHost('ADMIN.localhost', ADMIN)).toBe('admin');
    expect(surfaceForHost('admin.samarth.example', 'https://admin.samarth.example')).toBe('admin');
  });
  it('treats everything else as the employer app', () => {
    expect(surfaceForHost('localhost:3000', ADMIN)).toBe('app');
    expect(surfaceForHost('admin.localhost.evil.test', ADMIN)).toBe('app');
    expect(surfaceForHost(null, ADMIN)).toBe('app');
  });
});

describe('routeFor', () => {
  it('hides every admin page and admin API on the app host', () => {
    expect(routeFor('app', '/admin')).toEqual({ kind: 'notFound' });
    expect(routeFor('app', '/admin/jobs')).toEqual({ kind: 'notFound' });
    expect(routeFor('app', '/api/v1/admin/invite')).toEqual({ kind: 'notFound' });
    expect(routeFor('app', '/dashboard')).toEqual({ kind: 'next' });
    expect(routeFor('app', '/administrator-help')).toEqual({ kind: 'next' });
  });

  it('maps admin-host paths into the internal /admin tree and nothing else', () => {
    expect(routeFor('admin', '/')).toEqual({ kind: 'rewrite', pathname: '/admin' });
    expect(routeFor('admin', '/jobs')).toEqual({ kind: 'rewrite', pathname: '/admin/jobs' });
    expect(routeFor('admin', '/login')).toEqual({ kind: 'rewrite', pathname: '/admin/login' });
    // Employer pages therefore resolve to admin routes (which require an admin session) or 404.
    expect(routeFor('admin', '/dashboard')).toEqual({
      kind: 'rewrite',
      pathname: '/admin/dashboard',
    });
  });

  it('keeps employer APIs off the admin host and admin APIs on it', () => {
    expect(routeFor('admin', '/api/v1/jobs')).toEqual({ kind: 'notFound' });
    expect(routeFor('admin', '/api/v1/admin/invite')).toEqual({ kind: 'next' });
  });

  it('refuses the internal prefix on the admin host and allows health on both', () => {
    expect(routeFor('admin', '/admin/jobs')).toEqual({ kind: 'notFound' });
    expect(routeFor('admin', '/api/health')).toEqual({ kind: 'next' });
    expect(routeFor('app', '/api/health')).toEqual({ kind: 'next' });
  });
});

it('uses different auth cookie names per surface', () => {
  expect(authCookieName('app')).not.toBe(authCookieName('admin'));
});
