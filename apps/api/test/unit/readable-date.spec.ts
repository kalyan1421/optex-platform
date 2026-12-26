import { readableDate } from '../../src/common/readable-date';

describe('readableDate', () => {
  it.each([
    ['2026-12-29', 'Tue 29 Dec 2026'],
    ['2027-01-01', 'Fri 1 Jan 2027'],
    ['2028-02-29', 'Tue 29 Feb 2028'],
  ])('%s reads as %s', (date, words) => {
    expect(readableDate(date)).toBe(words);
  });

  it.each(['', 'tomorrow', '2026-13-40', '2026-12-29T10:00:00Z'])('leaves %p as it is', (text) => {
    expect(readableDate(text)).toBe(text);
  });
});
