import { groupByDay } from './hooks';

jest.mock('@/lib/push', () => ({}));
jest.mock('@/lib/api', () => ({}));

describe('groupByDay', () => {
  it('splits by the phone calendar day', () => {
    const now = new Date(2026, 11, 4, 9, 0);
    const at = (d: Date) => ({ created_at: d.toISOString() });
    const midnight = at(new Date(2026, 11, 4, 0, 0));
    const lateYesterday = at(new Date(2026, 11, 3, 23, 59));
    expect(groupByDay([midnight, lateYesterday], now)).toEqual({
      today: [midnight],
      earlier: [lateYesterday],
    });
  });
});
