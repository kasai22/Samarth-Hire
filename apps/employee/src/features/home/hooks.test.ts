import { firstName, greetingKey } from './hooks';

jest.mock('@/lib/api', () => ({}));

describe('home helpers', () => {
  it('greets by the device clock', () => {
    expect(greetingKey(new Date(2026, 11, 4, 8, 0))).toBe('morning');
    expect(greetingKey(new Date(2026, 11, 4, 12, 0))).toBe('afternoon');
    expect(greetingKey(new Date(2026, 11, 4, 16, 59))).toBe('afternoon');
    expect(greetingKey(new Date(2026, 11, 4, 17, 0))).toBe('evening');
  });

  it('uses the first name only', () => {
    expect(firstName('  Asha   Kumari ')).toBe('Asha');
    expect(firstName(null)).toBe('');
  });
});
