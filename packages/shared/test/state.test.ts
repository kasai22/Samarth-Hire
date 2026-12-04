import { describe, expect, it } from 'vitest';
import {
  APPLICATION_STATUSES,
  JOB_STATUSES,
  allowedNextStatuses,
  canTransitionJob,
  canTransitionOrder,
  computeJobExpiry,
  employerJobActions,
  isCorrection,
  isStandardApplicationTransition,
  jobAcceptsApplications,
  timelineSteps,
} from '../src';

describe('job state machine', () => {
  it('never lets an employer or admin publish a job directly', () => {
    for (const from of JOB_STATUSES) {
      expect(canTransitionJob(from, 'active', 'employer') && from !== 'paused').toBe(false);
    }
    expect(canTransitionJob('draft', 'active', 'admin')).toBe(false);
    expect(canTransitionJob('payment_pending', 'active', 'admin')).toBe(false);
  });

  it('publishes only via system (verified payment or credit)', () => {
    expect(canTransitionJob('payment_pending', 'active', 'system')).toBe(true);
    expect(canTransitionJob('draft', 'active', 'system')).toBe(true);
  });

  it('lets employers pause, resume and close; admin hide, restore and remove', () => {
    expect(canTransitionJob('active', 'paused', 'employer')).toBe(true);
    expect(canTransitionJob('paused', 'active', 'employer')).toBe(true);
    expect(canTransitionJob('active', 'closed', 'employer')).toBe(true);
    expect(canTransitionJob('active', 'suspended', 'admin')).toBe(true);
    expect(canTransitionJob('suspended', 'active', 'admin')).toBe(true);
    expect(canTransitionJob('active', 'removed', 'admin')).toBe(true);
    expect(canTransitionJob('active', 'removed', 'employer')).toBe(false);
  });

  it('treats removed as terminal', () => {
    for (const to of JOB_STATUSES) {
      for (const actor of ['employer', 'admin', 'system'] as const) {
        expect(canTransitionJob('removed', to, actor)).toBe(false);
      }
    }
  });

  it('never reactivates closed or expired jobs; they are duplicated instead (D-103)', () => {
    expect(employerJobActions('expired')).toEqual(['duplicate']);
    expect(employerJobActions('closed')).toEqual(['duplicate']);
    expect(employerJobActions('suspended')).toEqual([]);
    for (const from of ['closed', 'expired'] as const) {
      for (const to of ['active', 'payment_pending', 'draft'] as const) {
        for (const actor of ['employer', 'admin', 'system'] as const) {
          expect(canTransitionJob(from, to, actor)).toBe(false);
        }
      }
    }
  });

  it('computes expiry as the earlier of validity and deadline (IST end of day)', () => {
    const published = new Date('2026-12-01T04:30:00Z'); // 10:00 IST
    expect(computeJobExpiry(published, 30, null).toISOString()).toBe('2026-12-31T04:30:00.000Z');
    expect(computeJobExpiry(published, 30, '2026-12-10').toISOString()).toBe(
      '2026-12-10T18:29:59.999Z',
    );
    expect(computeJobExpiry(published, 30, '2027-03-01').toISOString()).toBe(
      '2026-12-31T04:30:00.000Z',
    );
  });

  it('accepts applications only while active and before expiry', () => {
    const now = new Date('2026-12-05T00:00:00Z');
    expect(
      jobAcceptsApplications(
        { status: 'active', expiresAt: new Date('2026-12-06T00:00:00Z') },
        now,
      ),
    ).toBe(true);
    expect(
      jobAcceptsApplications(
        { status: 'active', expiresAt: new Date('2026-12-04T00:00:00Z') },
        now,
      ),
    ).toBe(false);
    expect(
      jobAcceptsApplications(
        { status: 'paused', expiresAt: new Date('2026-12-06T00:00:00Z') },
        now,
      ),
    ).toBe(false);
  });
});

describe('application state machine', () => {
  it('allows forward moves including skips', () => {
    expect(isStandardApplicationTransition('applied', 'shortlisted')).toBe(true);
    expect(isStandardApplicationTransition('applied', 'interview_scheduled')).toBe(true);
    expect(isStandardApplicationTransition('contacted', 'selected')).toBe(true);
  });

  it('allows rejection from any non-terminal status', () => {
    for (const s of ['applied', 'shortlisted', 'contacted', 'interview_scheduled'] as const) {
      expect(isStandardApplicationTransition(s, 'rejected')).toBe(true);
    }
  });

  it('blocks backwards moves and changes out of terminal states without correction', () => {
    expect(isStandardApplicationTransition('contacted', 'shortlisted')).toBe(false);
    expect(isStandardApplicationTransition('selected', 'rejected')).toBe(false);
    expect(isStandardApplicationTransition('rejected', 'shortlisted')).toBe(false);
    expect(isCorrection('rejected', 'shortlisted')).toBe(true);
    expect(isCorrection('applied', 'applied')).toBe(false);
  });

  it('lets interview details be updated', () => {
    expect(isStandardApplicationTransition('interview_scheduled', 'interview_scheduled')).toBe(
      true,
    );
  });

  it('lists allowed next statuses for the employer menu', () => {
    expect(allowedNextStatuses('applied')).toEqual([
      'shortlisted',
      'contacted',
      'interview_scheduled',
      'selected',
      'rejected',
    ]);
    expect(allowedNextStatuses('selected')).toEqual([]);
    expect(APPLICATION_STATUSES).toHaveLength(6);
  });

  it('draws only visited steps and ends rejected timelines', () => {
    const steps = timelineSteps([
      { toStatus: 'applied', at: 'd1' },
      { toStatus: 'interview_scheduled', at: 'd2' },
      { toStatus: 'rejected', at: 'd3' },
    ]);
    expect(steps.map((s) => [s.status, s.state])).toEqual([
      ['applied', 'done'],
      ['interview_scheduled', 'done'],
      ['rejected', 'ended'],
    ]);
  });

  it('hides steps beyond the current one after a correction', () => {
    const steps = timelineSteps([
      { toStatus: 'applied', at: 'd1' },
      { toStatus: 'selected', at: 'd2' },
      { toStatus: 'shortlisted', at: 'd3' },
    ]);
    expect(steps.map((s) => s.status)).toEqual(['applied', 'shortlisted']);
    expect(steps.at(-1)?.state).toBe('current');
  });
});

describe('order state machine', () => {
  it('only reaches paid from unsettled states and never leaves refunded', () => {
    expect(canTransitionOrder('pending', 'paid')).toBe(true);
    expect(canTransitionOrder('expired', 'paid')).toBe(true); // late payment (D-52)
    expect(canTransitionOrder('paid', 'pending')).toBe(false);
    expect(canTransitionOrder('refunded', 'paid')).toBe(false);
  });
});
