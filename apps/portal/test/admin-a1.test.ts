import { describe, expect, it } from 'vitest';
import { ADMIN_ROLES, PERMISSIONS, roleHasPermission } from '@samarth/shared';
import { ADMIN_NAV, ADMIN_SECTIONS, adminNavFor } from '@/lib/nav';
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
    expect(ADMIN_SECTIONS as readonly string[]).not.toContain('admins');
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
