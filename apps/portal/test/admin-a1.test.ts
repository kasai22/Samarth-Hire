import { describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS, roleHasPermission } from '@samarth/shared';
import {
  adminRpcErrorCode,
  adminUserErrorKey,
  banDurationFor,
  isAssignableAdminRole,
} from '@/lib/admin-users';
import { ADMIN_SECTIONS, adminNavFor } from '@/lib/nav';
import { sessionUserFromClaims, gateFor } from '@/lib/session';

describe('admin roles (D-80)', () => {
  it('offers the four brief roles and never the legacy analyst role', () => {
    expect(isAssignableAdminRole('support')).toBe(true);
    expect(isAssignableAdminRole('super_admin')).toBe(true);
    expect(isAssignableAdminRole('analyst')).toBe(false);
    expect(isAssignableAdminRole('owner')).toBe(false);
  });

  it('gives Support lookup and support cases but no payments, refunds approval, exports or admin management', () => {
    expect(roleHasPermission('support', 'support.manage')).toBe(true);
    expect(roleHasPermission('support', 'refunds.request')).toBe(true);
    for (const p of ['payments.read', 'payments.refund', 'exports.personal_data', 'admins.manage', 'audit.read'] as const) {
      expect(roleHasPermission('support', p), p).toBe(false);
    }
    expect(ROLE_PERMISSIONS.operations).not.toContain('support.manage');
    expect(roleHasPermission('finance', 'payments.refund')).toBe(true);
  });

  it('shows the Admin users page only to admins.manage holders', () => {
    expect(adminNavFor('super_admin').map((i) => i.href)).toContain('/admins');
    expect(adminNavFor('support').map((i) => i.href)).not.toContain('/admins');
    expect(ADMIN_SECTIONS as readonly string[]).not.toContain('admins');
  });
});

describe('admin session gate', () => {
  it('requires MFA (aal2) and refuses deactivated admins (no admin_role claim)', () => {
    const base = { sub: 'u1', account_status: 'active', user_role: 'admin' };
    const mfaPending = sessionUserFromClaims({ ...base, admin_role: 'support', aal: 'aal1' });
    expect(gateFor('admin', mfaPending)).toBe('mfa');
    const ok = sessionUserFromClaims({ ...base, admin_role: 'support', aal: 'aal2' });
    expect(gateFor('admin', ok)).toBeNull();
    const deactivated = sessionUserFromClaims({ ...base, aal: 'aal2' });
    expect(gateFor('admin', deactivated)).toBe('wrong-role');
  });
});

describe('admin user management helpers', () => {
  it('maps errors and bans deactivated admins indefinitely', () => {
    expect(adminUserErrorKey('self')).toBe('admin.admins.errors.self');
    expect(adminUserErrorKey('nope')).toBe('errors.unknown');
    expect(adminRpcErrorCode({ code: '42501' })).toBe('forbidden');
    expect(
      adminRpcErrorCode({ code: '23514', message: 'at least one active super admin is required' }),
    ).toBe('last_super_admin');
    expect(adminRpcErrorCode({ code: 'XX000' })).toBe('unknown');
    expect(banDurationFor(false)).toBe('876000h');
    expect(banDurationFor(true)).toBe('none');
  });
});
