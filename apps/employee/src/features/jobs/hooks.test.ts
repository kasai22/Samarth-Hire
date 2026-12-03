import { daysAgo, filterCount } from './hooks';

describe('job helpers', () => {
  it('counts calendar days in the device time zone', () => {
    const now = new Date(2026, 11, 4, 9, 0);
    expect(daysAgo(new Date(2026, 11, 4, 0, 5).toISOString(), now)).toBe(0);
    expect(daysAgo(new Date(2026, 11, 3, 23, 50).toISOString(), now)).toBe(1);
    expect(daysAgo(new Date(2026, 10, 27, 12, 0).toISOString(), now)).toBe(7);
  });

  it('counts set filters, not the search text', () => {
    expect(filterCount({})).toBe(0);
    expect(filterCount({ q: 'helper', category_ids: [] })).toBe(0);
    expect(
      filterCount({ locality_ids: ['a', 'b'], salary_min: 15000, posted_within_days: 7 }),
    ).toBe(3);
  });
});
