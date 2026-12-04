import type * as api from '@/lib/api';
import { indiaToday, isClosedApplication, isPastDeadline } from './hooks';

jest.mock('@/lib/api', () => ({}));
jest.mock('@/lib/session', () => ({ STATUS_KEY: ['status'] }));

describe('apply rules', () => {
  it('uses the India date for the last date to apply', () => {
    // 20:00 UTC on 3 Dec is already 4 Dec in India (UTC+5:30).
    expect(indiaToday(new Date('2026-12-03T20:00:00Z'))).toBe('2026-12-04');
    expect(indiaToday(new Date('2026-12-03T18:00:00Z'))).toBe('2026-12-03');
  });

  it('closes a job once it expires or its last date to apply has passed', () => {
    const now = new Date('2026-12-04T06:00:00Z');
    const later = '2026-12-30T00:00:00Z';
    expect(isPastDeadline({ expires_at: later, application_deadline: null }, now)).toBe(false);
    expect(isPastDeadline({ expires_at: later, application_deadline: '2026-12-04' }, now)).toBe(
      false,
    );
    expect(isPastDeadline({ expires_at: later, application_deadline: '2026-12-03' }, now)).toBe(
      true,
    );
    expect(
      isPastDeadline({ expires_at: '2026-12-04T05:00:00Z', application_deadline: null }, now),
    ).toBe(true);
  });

  it('keeps applications the employer is still moving forward in Active', () => {
    const a = (status: api.ApplicationStatus, job_open: boolean) =>
      ({ status, job_open }) as api.ApplicationSummary;
    expect(isClosedApplication(a('applied', true))).toBe(false);
    expect(isClosedApplication(a('applied', false))).toBe(true);
    expect(isClosedApplication(a('interview_scheduled', false))).toBe(false);
    expect(isClosedApplication(a('selected', true))).toBe(true);
    expect(isClosedApplication(a('rejected', true))).toBe(true);
  });
});
