import { describe, expect, it } from 'vitest';

import { calendarFile } from './calendar';

const entry = {
  appointmentId: '00000000-0000-4000-8000-000000000001',
  startsAt: '2026-12-17T08:00:00+00:00',
  endsAt: '2026-12-17T08:30:00+00:00',
  title: 'Rendez-vous JoRapha',
  note: 'Ouvrez JoRapha pour les détails ; cette copie ne change pas, même si le rendez-vous est déplacé ou annulé.',
};
const now = new Date('2026-12-16T10:00:00.123Z');
const unfold = (s: string) => s.replace(/\r\n /g, '');

describe('calendarFile', () => {
  it('writes the time in UTC, so every phone shows the right hour', () => {
    const file = calendarFile(entry, now);
    expect(file).toContain('\r\nDTSTART:20261217T080000Z\r\n');
    expect(file).toContain('\r\nDTEND:20261217T083000Z\r\n');
    expect(file).toContain('\r\nDTSTAMP:20261216T100000Z\r\n');
  });

  it('holds only the neutral fields: no place, person or link', () => {
    const names = unfold(calendarFile(entry, now))
      .trimEnd()
      .split('\r\n')
      .map((l) => l.split(':')[0]);
    expect(names).toEqual([
      'BEGIN',
      'VERSION',
      'PRODID',
      'METHOD',
      'BEGIN',
      'UID',
      'DTSTAMP',
      'DTSTART',
      'DTEND',
      'SUMMARY',
      'DESCRIPTION',
      'CLASS',
      'END',
      'END',
    ]);
  });

  it('folds long lines at 75 bytes without breaking accents, and escapes the text', () => {
    const file = calendarFile(entry, now);
    for (const line of file.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(unfold(file)).toContain(String.raw`détails \; cette copie ne change pas\, même`);
    expect(calendarFile({ ...entry, title: String.raw`a\b` }, now)).toContain(
      String.raw`SUMMARY:a\\b`,
    );
    expect(calendarFile({ ...entry, title: 'a\nEND:VEVENT' }, now)).toContain(
      'SUMMARY:a\\nEND:VEVENT\r\n',
    );
  });
});
