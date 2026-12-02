/**
 * A birth date shown only as precisely as it is known: a year alone is never displayed as "1 January", which would be
 * a false identity detail (wrong-patient risk). Dates are calendar dates, so they are formatted in UTC.
 */
export type BirthLabel =
  | { key: 'profile.born'; values: { date: string } }
  | { key: 'profile.bornMonth'; values: { month: string } }
  | { key: 'profile.bornYear' | 'profile.bornAbout'; values: { year: string } }
  | { key: 'profile.bornUnknown'; values: Record<string, never> };

/** The only two formats used: a full date, or a month and year. */
export type BirthFormat =
  { dateStyle: 'medium'; timeZone: 'UTC' } | { month: 'long'; year: 'numeric'; timeZone: 'UTC' };

export function birthLabel(
  date: string | null | undefined,
  precision: string | null | undefined,
  format: (value: Date, options: BirthFormat) => string,
): BirthLabel {
  if (!date) return { key: 'profile.bornUnknown', values: {} };
  const value = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(value.getTime())) return { key: 'profile.bornUnknown', values: {} };
  const year = String(value.getUTCFullYear());
  switch (precision) {
    case 'exact':
      return {
        key: 'profile.born',
        values: { date: format(value, { dateStyle: 'medium', timeZone: 'UTC' }) },
      };
    case 'year_month':
      return {
        key: 'profile.bornMonth',
        values: { month: format(value, { month: 'long', year: 'numeric', timeZone: 'UTC' }) },
      };
    case 'year':
      return { key: 'profile.bornYear', values: { year } };
    case 'estimated':
      return { key: 'profile.bornAbout', values: { year } };
    default:
      return { key: 'profile.bornUnknown', values: {} };
  }
}
