import { describe, expect, it } from 'vitest';

import { birthLabel, type BirthFormat } from './birth';

const format = (value: Date, options: BirthFormat) =>
  new Intl.DateTimeFormat('en-GB', options).format(value);

describe('birthLabel', () => {
  it('shows a date only as precisely as it is known', () => {
    expect(birthLabel('2015-01-01', 'year', format)).toEqual({
      key: 'profile.bornYear',
      values: { year: '2015' },
    });
    expect(birthLabel('2015-03-01', 'year_month', format)).toEqual({
      key: 'profile.bornMonth',
      values: { month: 'March 2015' },
    });
    expect(birthLabel('2015-03-09', 'exact', format)).toEqual({
      key: 'profile.born',
      values: { date: '9 Mar 2015' },
    });
    expect(birthLabel('2015-01-01', 'estimated', format).key).toBe('profile.bornAbout');
  });

  it('never invents a date', () => {
    expect(birthLabel(null, 'exact', format).key).toBe('profile.bornUnknown');
    expect(birthLabel('not a date', 'exact', format).key).toBe('profile.bornUnknown');
    expect(birthLabel('2015-01-01', 'unknown', format).key).toBe('profile.bornUnknown');
  });
});
