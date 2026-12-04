import { describe, expect, it } from 'vitest';
import { employerNavFor } from '@/lib/nav';
import {
  activityKey,
  invitationLink,
  isAssignableRole,
  isForbidden,
  isInvitationToken,
  teamErrorKey,
} from '@/lib/team';

describe('team helpers (E2)', () => {
  it('accepts only well-formed invitation tokens', () => {
    expect(isInvitationToken('a'.repeat(64))).toBe(true);
    expect(isInvitationToken('A'.repeat(64))).toBe(false);
    expect(isInvitationToken('a'.repeat(63))).toBe(false);
    expect(isInvitationToken('../../etc')).toBe(false);
    expect(isInvitationToken(undefined)).toBe(false);
  });

  it('builds invitation links on the employer origin', () => {
    expect(invitationLink('https://app.example.test/', 'f'.repeat(64))).toBe(
      `https://app.example.test/invite/${'f'.repeat(64)}`,
    );
  });

  it('never offers owner as an assignable role', () => {
    expect(isAssignableRole('recruiter')).toBe(true);
    expect(isAssignableRole('hiring_manager')).toBe(true);
    expect(isAssignableRole('owner')).toBe(false);
    expect(isAssignableRole('super_admin')).toBe(false);
  });

  it('maps RPC errors to message keys and hides unknown codes', () => {
    expect(teamErrorKey('already_invited')).toBe('employer.team.errors.alreadyInvited');
    expect(teamErrorKey('email_mismatch')).toBe('employer.invite.errors.emailMismatch');
    expect(teamErrorKey('something_else')).toBe('errors.unknown');
    expect(teamErrorKey(undefined)).toBe('errors.unknown');
    expect(isForbidden({ code: '42501' })).toBe(true);
    expect(isForbidden({ code: 'P0001' })).toBe(false);
  });

  it('labels activity lines by kind and event', () => {
    const base = { from: null, to: null, subject: null, actor: null, at: '2026-12-05T00:00:00Z' };
    expect(activityKey({ ...base, kind: 'team', event: 'joined' })).toBe('employer.activity.team.joined');
    expect(activityKey({ ...base, kind: 'verification', event: 'verified' })).toBe(
      'employer.activity.verification.verified',
    );
  });

  it('shows Team to every member and Activity only with activity.view', () => {
    const hrefs = (p: Parameters<typeof employerNavFor>[0]) =>
      [...employerNavFor(p).main, ...employerNavFor(p).account].map((i) => i.href);
    expect(hrefs(['company.view', 'team.view'])).toContain('/team');
    expect(hrefs(['company.view', 'team.view'])).not.toContain('/activity');
    expect(hrefs(['team.view', 'activity.view'])).toContain('/activity');
  });
});
