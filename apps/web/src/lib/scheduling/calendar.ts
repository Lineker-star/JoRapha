/** What a calendar entry may hold. Deliberately no patient, clinician, facility or kind of visit (see calendarFile). */
export interface CalendarEntry {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  title: string;
  note: string;
}

const utc = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapeText = (s: string) => s.replace(/([,;\\])/g, '\\$1').replace(/\r\n|\r|\n/g, '\\n');

/** RFC 5545 3.1: at most 75 bytes a line, the rest on lines that start with a space. Never cuts a character. */
function fold(line: string): string {
  const out: string[] = [];
  let part = '';
  let bytes = 0;
  for (const ch of line) {
    const size = new TextEncoder().encode(ch).length;
    if (bytes + size > 75) {
      out.push(part);
      part = ' ';
      bytes = 1;
    }
    part += ch;
    bytes += size;
  }
  return [...out, part].join('\r\n');
}

/**
 * One appointment as an iCalendar file. Phone calendars are often copied to Google or Apple and shown on the lock
 * screen, so the entry holds a neutral title and the time only. The same appointment keeps the same UID, so adding
 * it twice does not make two entries in calendars that support it.
 */
export function calendarFile(entry: CalendarEntry, now: Date): string {
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//JoRapha//Appointments//EN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${entry.appointmentId}@jorapha`,
      `DTSTAMP:${utc(now)}`,
      `DTSTART:${utc(new Date(entry.startsAt))}`,
      `DTEND:${utc(new Date(entry.endsAt))}`,
      `SUMMARY:${escapeText(entry.title)}`,
      `DESCRIPTION:${escapeText(entry.note)}`,
      'CLASS:PRIVATE',
      'END:VEVENT',
      'END:VCALENDAR',
    ]
      .map(fold)
      .join('\r\n') + '\r\n'
  );
}
