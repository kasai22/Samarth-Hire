import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminGatePath, isSameHostPath, navigateTo, navigationTarget } from '@/lib/action-navigation';
import { IDLE, type FormState } from '@/lib/forms';
import { gateFor, sessionUserFromClaims } from '@/lib/session';

// Regression: the admin sign-in was accepted but the browser stayed on /login. A server action's
// redirect('/mfa') is pre-rendered by Next.js with an internal fetch to the server's own origin,
// and Node's fetch drops the forwarded admin Host header, so the proxy rendered the EMPLOYER
// surface (unknown section -> /login). Admin-host actions now return { status: 'redirect' } and
// the browser navigates through the proxy itself. These tests cover login -> MFA -> console.

// ---- fake Supabase (no network, no real credentials) ----------------------------------------
type Claims = Record<string, unknown> | null;
const state = {
  signInError: null as null | { code: string; message: string },
  claims: null as Claims,
  totp: [] as { id: string; status: string }[],
  verifyError: null as null | { code: string; message: string },
  adminMe: null as null | Record<string, unknown>,
  rpcResult: { ok: true } as Record<string, unknown>,
};
const calls = { signOut: 0, signIn: 0, verify: 0, enroll: 0, rpc: [] as string[] };

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const FACTOR_ID = '00000000-0000-4000-8000-0000000000f1';
const adminClaims = (aal: 'aal1' | 'aal2') => ({
  sub: ADMIN_ID,
  user_role: 'admin',
  admin_role: 'admin',
  account_status: 'active',
  aal,
});
const employerClaims = {
  sub: '00000000-0000-4000-8000-000000000002',
  user_role: 'employer',
  account_status: 'active',
  aal: 'aal1',
};

const fakeClient = {
  auth: {
    signInWithPassword: async () => {
      calls.signIn += 1;
      if (state.signInError) return { data: {}, error: state.signInError };
      return { data: {}, error: null };
    },
    getClaims: async () => ({ data: state.claims ? { claims: state.claims } : null, error: null }),
    signOut: async () => {
      calls.signOut += 1;
      state.claims = null;
      return { error: null };
    },
    mfa: {
      listFactors: async () => ({ data: { totp: state.totp, all: state.totp }, error: null }),
      unenroll: async () => ({ error: null }),
      enroll: async () => {
        calls.enroll += 1;
        // Placeholder values only: the real QR code and secret never reach tests or logs.
        return { data: { id: FACTOR_ID, totp: { qr_code: 'data:image/svg+xml,test', secret: 'TEST' } }, error: null };
      },
      challengeAndVerify: async () => {
        calls.verify += 1;
        if (state.verifyError) return { data: null, error: state.verifyError };
        state.claims = adminClaims('aal2');
        return { data: {}, error: null };
      },
    },
  },
  rpc: async (fn: string) => {
    calls.rpc.push(fn);
    if (fn === 'admin_me') return { data: state.adminMe, error: null };
    return { data: state.rpcResult, error: null };
  },
};

vi.mock('@/server/supabase', () => ({ userClient: async () => fakeClient }));
vi.mock('@/server/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
// Admin-host actions must never use a server redirect: make any call fail the test loudly.
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect(${to}) called from an admin-host action`);
  },
  notFound: () => {
    throw new Error('notFound called');
  },
}));

const { signInAdmin, enrollMfa, verifyMfa } = await import('@/app/admin/actions');
const { reviewRewards } = await import('@/app/admin/(console)/rewards/actions');
const { adminActionContext } = await import('@/server/admin');

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
// Never a real credential: a fixed placeholder for the fake client above.
const LOGIN = { email: 'Admin@Example.test', password: 'placeholder-password' };
const activeAdminMe = {
  is_admin: true,
  is_active: true,
  user_id: ADMIN_ID,
  email: 'admin@example.test',
  full_name: 'Admin',
  role: 'admin',
  aal: 'aal2',
  permissions: ['rewards.manage', 'jobs.moderate', 'packages.manage'],
};

beforeEach(() => {
  state.signInError = null;
  state.claims = null;
  state.totp = [];
  state.verifyError = null;
  state.adminMe = activeAdminMe;
  state.rpcResult = { ok: true };
  calls.signOut = 0;
  calls.signIn = 0;
  calls.verify = 0;
  calls.enroll = 0;
  calls.rpc = [];
});

describe('action navigation helper', () => {
  it('accepts same-host paths only', () => {
    for (const ok of ['/', '/mfa', '/rewards?done=approve', '/login?error=deactivated']) {
      expect(isSameHostPath(ok), ok).toBe(true);
    }
    for (const bad of [
      '',
      'mfa',
      '//evil.example/mfa',
      '/\\evil.example',
      'https://evil.example/',
      'javascript:alert(1)',
      '/mfa\nSet-Cookie: x=1',
      '/a\u0000b',
      null,
      42,
    ]) {
      expect(isSameHostPath(bad), String(bad)).toBe(false);
    }
  });

  it('builds redirect states and refuses unsafe targets', () => {
    expect(navigateTo('/mfa')).toEqual({ status: 'redirect', to: '/mfa' });
    expect(() => navigateTo('https://evil.example/')).toThrow();
    expect(navigationTarget({ status: 'redirect', to: '/' })).toBe('/');
    expect(navigationTarget({ status: 'redirect', to: '//evil.example' })).toBeNull();
    expect(navigationTarget(IDLE)).toBeNull();
    expect(navigationTarget({ status: 'success', message: 'x' })).toBeNull();
  });

  it('maps every admin gate to an admin-host path', () => {
    const user = (claims: Record<string, unknown>) => sessionUserFromClaims(claims);
    expect(adminGatePath(gateFor('admin', null))).toBe('/login');
    expect(adminGatePath(gateFor('admin', user(adminClaims('aal1'))))).toBe('/mfa');
    expect(adminGatePath(gateFor('admin', user(adminClaims('aal2'))))).toBeNull();
    expect(adminGatePath(gateFor('admin', user(employerClaims)))).toBe('/login');
  });
});

describe('admin sign-in -> MFA -> console', () => {
  it('invalid credentials stay on sign-in with an error and no navigation', async () => {
    state.signInError = { code: 'invalid_credentials', message: 'Invalid login credentials' };
    const r = await signInAdmin(IDLE, form(LOGIN));
    expect(r).toMatchObject({ status: 'error', error: 'auth.errors.invalidCredentials' });
    expect(navigationTarget(r)).toBeNull();
    // The password is never echoed back into the form state.
    expect(JSON.stringify(r)).not.toContain(LOGIN.password);
  });

  it('empty fields are refused before calling Supabase', async () => {
    const r = await signInAdmin(IDLE, form({ email: '', password: '' }));
    expect(r.status).toBe('error');
    expect(calls.signIn).toBe(0);
  });

  it('valid Admin credentials (MFA not yet done) navigate to /mfa', async () => {
    state.signInError = null;
    // After the password, Supabase issues an aal1 session for the Admin.
    fakeClient.auth.signInWithPassword = (async () => {
      calls.signIn += 1;
      state.claims = adminClaims('aal1');
      return { data: {}, error: null };
    }) as typeof fakeClient.auth.signInWithPassword;
    const r = await signInAdmin(IDLE, form(LOGIN));
    expect(r).toEqual({ status: 'redirect', to: '/mfa' });
    expect(calls.signOut).toBe(0);
    expect(JSON.stringify(r)).not.toContain(LOGIN.password);
  });

  it('employer and candidate accounts are signed out and refused', async () => {
    for (const claims of [employerClaims, { ...employerClaims, user_role: 'candidate' }]) {
      fakeClient.auth.signInWithPassword = (async () => {
        state.claims = claims;
        return { data: {}, error: null };
      }) as typeof fakeClient.auth.signInWithPassword;
      calls.signOut = 0;
      const r = await signInAdmin(IDLE, form(LOGIN));
      expect(r).toMatchObject({ status: 'error', error: 'admin.auth.notAdmin' });
      expect(calls.signOut).toBe(1);
    }
  });

  it('a deactivated Admin (no admin_role claim) is signed out and refused', async () => {
    fakeClient.auth.signInWithPassword = (async () => {
      state.claims = { ...adminClaims('aal1'), admin_role: undefined };
      return { data: {}, error: null };
    }) as typeof fakeClient.auth.signInWithPassword;
    const r = await signInAdmin(IDLE, form(LOGIN));
    expect(r).toMatchObject({ status: 'error', error: 'admin.auth.notAdmin' });
    expect(calls.signOut).toBe(1);
  });

  it('unenrolled Admin: enrolment starts, a correct code opens the console', async () => {
    state.claims = adminClaims('aal1');
    const started = await enrollMfa();
    expect(started).toMatchObject({ status: 'success', data: { factorId: FACTOR_ID } });
    const done = await verifyMfa(IDLE, form({ factorId: FACTOR_ID, code: '123456' }));
    expect(done).toEqual({ status: 'redirect', to: '/' });
    expect(state.claims?.aal).toBe('aal2');
  });

  it('enrolled Admin asking to enrol again is sent to the /mfa code challenge', async () => {
    state.claims = adminClaims('aal1');
    state.totp = [{ id: FACTOR_ID, status: 'verified' }];
    expect(await enrollMfa()).toEqual({ status: 'redirect', to: '/mfa' });
    expect(calls.enroll).toBe(0);
  });

  it('a wrong or malformed code stays on /mfa with a field error', async () => {
    state.claims = adminClaims('aal1');
    state.verifyError = { code: 'mfa_verification_failed', message: 'Invalid TOTP code' };
    const wrong = await verifyMfa(IDLE, form({ factorId: FACTOR_ID, code: '000000' }));
    expect(wrong).toMatchObject({ status: 'error', fields: { code: 'auth.errors.mfaInvalid' } });
    const malformed = await verifyMfa(IDLE, form({ factorId: FACTOR_ID, code: '12ab' }));
    expect(malformed).toMatchObject({ status: 'error', fields: { code: 'admin.mfa.codeFormat' } });
    expect(navigationTarget(wrong)).toBeNull();
    expect(state.claims?.aal).toBe('aal1');
  });
});

describe('console actions keep the session gates without server redirects', () => {
  it('signed out -> /login, MFA pending -> /mfa, employer -> /login', async () => {
    state.claims = null;
    expect(await adminActionContext()).toEqual({ status: 'redirect', to: '/login' });
    state.claims = adminClaims('aal1');
    expect(await adminActionContext()).toEqual({ status: 'redirect', to: '/mfa' });
    state.claims = employerClaims;
    expect(await adminActionContext()).toEqual({ status: 'redirect', to: '/login' });
    expect(calls.rpc).not.toContain('admin_me');
  });

  it('MFA-verified active Admin gets the context from admin_me', async () => {
    state.claims = adminClaims('aal2');
    expect(await adminActionContext()).toMatchObject({ userId: ADMIN_ID, role: 'admin' });
  });

  it('an Admin deactivated in the database is signed out and told why', async () => {
    state.claims = adminClaims('aal2');
    state.adminMe = { ...activeAdminMe, is_active: false };
    expect(await adminActionContext()).toEqual({ status: 'redirect', to: '/login?error=deactivated' });
    expect(calls.signOut).toBe(1);
  });

  it('rewards review: refused when signed out, result shown on /rewards', async () => {
    state.claims = null;
    const refused = await reviewRewards(IDLE, form({ id: ADMIN_ID, intent: 'approve' }));
    expect(refused).toEqual({ status: 'redirect', to: '/login' });
    expect(calls.rpc).toEqual([]);

    state.claims = adminClaims('aal2');
    const r: FormState = await reviewRewards(IDLE, form({ id: ADMIN_ID, intent: 'approve', note: '' }));
    expect(r).toEqual({ status: 'redirect', to: '/rewards?done=approve' });

    state.adminMe = { ...activeAdminMe, permissions: [] };
    const noPerm = await reviewRewards(IDLE, form({ id: ADMIN_ID, intent: 'approve' }));
    expect(noPerm).toEqual({ status: 'redirect', to: '/rewards?error=forbidden' });
  });
});

describe('route handlers stay on the host the browser is on', () => {
  // request.url carries the server's bind address, not the admin Host, so redirects are relative.
  it('sign-out ends the session and sends the browser to /login on the same host', async () => {
    const { logout } = await import('@/server/logout');
    state.claims = adminClaims('aal1');
    const res = await logout();
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/login');
    expect(calls.signOut).toBe(1);
  });

  it('email links complete on the same host and never redirect off-site', async () => {
    const { confirmEmailLink } = await import('@/server/auth-confirm');
    const { NextRequest } = await import('next/server');
    const exchange = vi.fn(async () => ({ data: {}, error: null }));
    Object.assign(fakeClient.auth, { exchangeCodeForSession: exchange });
    // Bind address deliberately differs from the admin host the browser used.
    const at = (q: string) => new NextRequest(`http://localhost:3000/auth/confirm?${q}`);
    const ok = await confirmEmailLink(at('code=abc&next=/reset-password'));
    expect(ok.headers.get('location')).toBe('/reset-password');
    const offsite = await confirmEmailLink(at('code=abc&next=//evil.example/x'));
    expect(offsite.headers.get('location')).toBe('/');
    const missing = await confirmEmailLink(at(''));
    expect(missing.headers.get('location')).toBe('/login?error=link_expired');
  });

  it('refuses absolute or protocol-relative targets', async () => {
    const { sameHostRedirect } = await import('@/server/same-host-redirect');
    expect(() => sameHostRedirect('https://evil.example/')).toThrow();
    expect(() => sameHostRedirect('//evil.example/')).toThrow();
    expect(sameHostRedirect('/login').headers.get('location')).toBe('/login');
  });
});

describe('guard: admin-host server actions never call redirect()', () => {
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(name)) files.push(p);
    }
  };
  walk(join(src, 'app', 'admin'));
  const actionFiles = files.filter((p) => /^\s*['"]use server['"]/.test(readFileSync(p, 'utf8')));

  it('finds the admin action modules', () => {
    expect(actionFiles.length).toBeGreaterThanOrEqual(4);
  });

  it.each(actionFiles.map((p) => [relative(src, p).replaceAll('\\', '/'), p]))(
    '%s returns navigation states instead',
    (_name, p) => {
      // Comments may explain the rule; only code is checked.
      const code = readFileSync(p, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      expect(code).not.toMatch(/from ['"]next\/navigation['"]/);
      expect(code).not.toMatch(/\bredirect\(/);
      // requireAdmin/getAdminContext redirect; actions use adminActionContext.
      expect(code).not.toMatch(/\b(requireAdmin|getAdminContext)\(/);
    },
  );
});
