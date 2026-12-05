import { describe, expect, it } from 'vitest';
import { ADMIN_ROLES, PERMISSIONS, roleHasPermission } from '@samarth/shared';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN_NAV, adminNavFor } from '@/lib/nav';
import { sessionUserFromClaims, gateFor } from '@/lib/session';

describe('single Admin role (D-109)', () => {
  it('has one role holding every permission and no admin management', () => {
    expect(ADMIN_ROLES).toEqual(['admin']);
    for (const p of PERMISSIONS) expect(roleHasPermission('admin', p), p).toBe(true);
    expect((PERMISSIONS as readonly string[]).includes('admins.manage')).toBe(false);
  });

  it('shows the Admin every console section and no Admin users page', () => {
    expect(adminNavFor('admin')).toEqual(ADMIN_NAV);
    expect(ADMIN_NAV.map((i) => i.href)).not.toContain('/admins');
  });

  it('links every console nav item to a built page, with no placeholder sections (release Phase 1)', () => {
    const dir = fileURLToPath(new URL('../src/app/admin/(console)/', import.meta.url));
    for (const item of ADMIN_NAV) {
      const page = item.href === '/' ? 'page.tsx' : `${item.href.slice(1)}/page.tsx`;
      expect(existsSync(resolve(dir, page)), item.href).toBe(true);
    }
    expect(existsSync(resolve(dir, '[section]'))).toBe(false);
    for (const deferred of ['/analytics', '/taxonomy', '/content']) {
      expect(ADMIN_NAV.map((i) => i.href)).not.toContain(deferred);
    }
  });
});

describe('admin session gate', () => {
  it('requires MFA (aal2) and refuses deactivated admins (no admin_role claim)', () => {
    const base = { sub: 'u1', account_status: 'active', user_role: 'admin' };
    const mfaPending = sessionUserFromClaims({ ...base, admin_role: 'admin', aal: 'aal1' });
    expect(gateFor('admin', mfaPending)).toBe('mfa');
    const ok = sessionUserFromClaims({ ...base, admin_role: 'admin', aal: 'aal2' });
    expect(gateFor('admin', ok)).toBeNull();
    const deactivated = sessionUserFromClaims({ ...base, aal: 'aal2' });
    expect(gateFor('admin', deactivated)).toBe('wrong-role');
  });

  it('refuses retired multi-admin role claims (D-109)', () => {
    const base = { sub: 'u1', account_status: 'active', user_role: 'admin', aal: 'aal2' };
    for (const legacy of ['super_admin', 'operations', 'finance', 'support', 'analyst']) {
      expect(gateFor('admin', sessionUserFromClaims({ ...base, admin_role: legacy })), legacy).toBe(
        'wrong-role',
      );
    }
  });
});
