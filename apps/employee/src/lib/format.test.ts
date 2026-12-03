import { formatBytes, formatPhone, formatRupees, parseDisplayDate, toDisplayDate } from './format';

describe('format', () => {
  it('parses DD/MM/YYYY only for real calendar dates', () => {
    expect(parseDisplayDate('5/1/2027')).toBe('2027-01-05');
    expect(parseDisplayDate(' 29/02/2028 ')).toBe('2028-02-29');
    expect(parseDisplayDate('29/02/2027')).toBeNull();
    expect(parseDisplayDate('31/04/2027')).toBeNull();
    expect(parseDisplayDate('2027-01-05')).toBeNull();
    expect(parseDisplayDate('')).toBeNull();
  });

  it('round-trips display dates', () => {
    expect(toDisplayDate('2027-01-05')).toBe('05/01/2027');
    expect(toDisplayDate(null)).toBe('');
  });

  it('formats Indian numbers, phones and sizes', () => {
    expect(formatPhone('+919876543210')).toBe('+91 98765 43210');
    expect(formatRupees(150000)).toBe('₹1,50,000');
    expect(formatBytes(500)).toBe('1 KB');
    expect(formatBytes(1536 * 1024)).toBe('1.5 MB');
  });
});
