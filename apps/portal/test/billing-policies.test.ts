import { describe, expect, it } from 'vitest';
import { employerJobActions, memberPermissionAllowed } from '@samarth/shared';
import { parseExpiryMonths, parseReminderDays } from '@/lib/admin-packages';
import { assertStartupEnv, deploymentEnv, fakePaymentsProblem, originsProblem, parseServerEnv } from '@/lib/env';
import { checkoutErrorKey } from '@/lib/payments';
import { teamErrorKey } from '@/lib/team';

describe('production origins guard (D-53)', () => {
  const pub = (app: string, admin: string) => ({
    NEXT_PUBLIC_APP_ORIGIN: app,
    NEXT_PUBLIC_ADMIN_ORIGIN: admin,
  });
  const prod = { NODE_ENV: 'production', VERCEL_ENV: 'production', PAYMENT_PROVIDER: 'razorpay_test' };

  it('needs https and two different hosts in production only', () => {
    expect(originsProblem('production', 'https://app.example.in', 'https://admin.example.in')).toBeNull();
    expect(originsProblem('production', 'http://app.example.in', 'https://admin.example.in')).toMatch(/https/);
    expect(originsProblem('production', 'https://example.in', 'https://example.in:8443')).toMatch(/different hosts/);
    expect(originsProblem('production', 'not a url', 'https://admin.example.in')).toMatch(/valid URLs/);
    expect(originsProblem('preview', 'http://localhost:3000', 'http://localhost:3000')).toBeNull();
    expect(originsProblem('development', 'http://localhost:3000', 'http://admin.localhost:3000')).toBeNull();
  });

  it('refuses to start a production server built with local origins', () => {
    expect(() => assertStartupEnv(prod, pub('http://localhost:3000', 'http://admin.localhost:3000'))).toThrow(
      /Refusing to start: .*https/,
    );
    expect(() => assertStartupEnv(prod, pub('https://app.example.in', 'https://admin.example.in'))).not.toThrow();
    expect(() =>
      assertStartupEnv({ NODE_ENV: 'production', SAMARTH_ENV: 'test' }, pub('http://localhost:3100', 'http://admin.localhost:3100')),
    ).not.toThrow();
  });
});

describe('fake payment provider guard (D-106)', () => {
  it('derives the deployment, letting any production signal win', () => {
    expect(deploymentEnv({ NODE_ENV: 'development' })).toBe('development');
    expect(deploymentEnv({ NODE_ENV: 'test' })).toBe('test');
    // `next start` without a declaration is treated as production (fail closed).
    expect(deploymentEnv({ NODE_ENV: 'production' })).toBe('production');
    expect(deploymentEnv({ NODE_ENV: 'production', SAMARTH_ENV: 'test' })).toBe('test');
    expect(deploymentEnv({ NODE_ENV: 'production', VERCEL_ENV: 'preview' })).toBe('preview');
    // No override can turn a production deployment into something else.
    expect(deploymentEnv({ NODE_ENV: 'production', VERCEL_ENV: 'production', SAMARTH_ENV: 'test' })).toBe('production');
    expect(deploymentEnv({ NODE_ENV: 'development', SAMARTH_ENV: 'production' })).toBe('production');
    expect(deploymentEnv({ NODE_ENV: 'development', VERCEL_ENV: 'production', SAMARTH_ENV: 'development' })).toBe('production');
  });

  it('refuses fake payments in production, even when the provider is left unset', () => {
    const prod = { NODE_ENV: 'production', VERCEL_ENV: 'production' };
    expect(fakePaymentsProblem({ ...prod, PAYMENT_PROVIDER: 'fake' })).toMatch(/not allowed in production/);
    expect(fakePaymentsProblem(prod)).toMatch(/not allowed in production/);
    expect(fakePaymentsProblem({ ...prod, PAYMENT_PROVIDER: 'fake', ALLOW_FAKE_PAYMENTS_IN_PREVIEW: 'true', SAMARTH_ENV: 'test' })).toMatch(
      /not allowed in production/,
    );
    expect(fakePaymentsProblem({ ...prod, PAYMENT_PROVIDER: 'razorpay_test' })).toBeNull();
    expect(() => assertStartupEnv({ ...prod, PAYMENT_PROVIDER: 'fake' })).toThrow(/Refusing to start/);
    expect(() => parseServerEnv({ ...prod, PAYMENT_PROVIDER: 'fake' })).toThrow(/not allowed in production/);
  });

  it('allows fake payments in development and tests, and in preview only when declared', () => {
    expect(fakePaymentsProblem({ NODE_ENV: 'development', PAYMENT_PROVIDER: 'fake' })).toBeNull();
    expect(fakePaymentsProblem({ NODE_ENV: 'production', SAMARTH_ENV: 'test', PAYMENT_PROVIDER: 'fake' })).toBeNull();
    expect(fakePaymentsProblem({ NODE_ENV: 'production', VERCEL_ENV: 'preview', PAYMENT_PROVIDER: 'fake' })).toMatch(
      /ALLOW_FAKE_PAYMENTS_IN_PREVIEW/,
    );
    expect(
      fakePaymentsProblem({ NODE_ENV: 'production', VERCEL_ENV: 'preview', PAYMENT_PROVIDER: 'fake', ALLOW_FAKE_PAYMENTS_IN_PREVIEW: 'true' }),
    ).toBeNull();
    expect(() => assertStartupEnv({ NODE_ENV: 'development' })).not.toThrow();
  });
});

describe('credit policy inputs (D-100)', () => {
  it('parses reminder days and expiry months', () => {
    expect(parseReminderDays('30, 7')).toEqual([30, 7]);
    expect(parseReminderDays('7 30 30')).toEqual([30, 7]);
    expect(parseReminderDays('')).toBeNull();
    expect(parseReminderDays('1,2,3,4')).toBeNull();
    expect(parseReminderDays('0')).toBeNull();
    expect(parseReminderDays('91')).toBeNull();
    expect(parseReminderDays('7.5')).toBeNull();
    expect(parseExpiryMonths('12')).toBe(12);
    expect(parseExpiryMonths('0')).toBeNull();
    expect(parseExpiryMonths('61')).toBeNull();
    expect(parseExpiryMonths('x')).toBeNull();
  });
});

describe('purchasing permissions and re-posting (D-103, D-104)', () => {
  it('narrows only an HR Admin’s billing permissions', () => {
    expect(memberPermissionAllowed('hr_admin', 'full', 'billing.purchase')).toBe(true);
    expect(memberPermissionAllowed('hr_admin', 'view', 'billing.purchase')).toBe(false);
    expect(memberPermissionAllowed('hr_admin', 'view', 'billing.view')).toBe(true);
    expect(memberPermissionAllowed('hr_admin', 'none', 'billing.view')).toBe(false);
    expect(memberPermissionAllowed('hr_admin', 'none', 'jobs.publish')).toBe(true);
    expect(memberPermissionAllowed('owner', 'none', 'billing.purchase')).toBe(true);
  });

  it('offers Duplicate, not reactivation, for closed and expired jobs', () => {
    expect(employerJobActions('closed')).toEqual(['duplicate']);
    expect(checkoutErrorKey('repost_requires_duplicate')).toBe('billing.errors.repostRequiresDuplicate');
    expect(teamErrorKey('not_hr_admin')).toBe('employer.team.errors.notHrAdmin');
  });
});
