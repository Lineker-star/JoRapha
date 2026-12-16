/*
 * The visits shown in the app: the person's own and those of the people they help, read from the server each time.
 * Rules without native modules, so they are unit-tested. Nothing is kept on the phone: without a connection the screen
 * says so instead of showing an old time.
 */
export type AppointmentStatus =
  | 'requested'
  | 'confirmed'
  | 'declined'
  | 'checked_in'
  | 'in_progress'
  | 'completed'
  | 'no_show'
  | 'cancelled';

export interface Appointment {
  appointment_id: string;
  patient_name: string | null;
  starts_at: string;
  ends_at: string;
  channel: 'in_person' | 'video' | 'audio' | 'chat';
  status: AppointmentStatus;
  hold_expires_at: string;
  practitioner_name: string | null;
  organization_name: string;
  location_name: string | null;
  /** The signed-in person's own visit. */
  mine: boolean;
}

export interface Caregiver {
  patient_id: string | null;
  effective: boolean;
  scopes: string[];
}

const ACTIVE: readonly AppointmentStatus[] = [
  'requested',
  'confirmed',
  'checked_in',
  'in_progress',
];

/** Nobody answered in time: the server releases it shortly after, and it must not look like a visit. */
export const holdExpired = (a: Appointment, now: number): boolean =>
  a.status === 'requested' && Date.parse(a.hold_expires_at) <= now;

/** The people whose visits this person may see. The database checks each request again. */
export const peopleHelped = (links: readonly Caregiver[]): string[] => [
  ...new Set(
    links
      .filter(
        (l) =>
          l.effective &&
          l.patient_id !== null &&
          (l.scopes.includes('view_record') || l.scopes.includes('book_appointments')),
      )
      .map((l) => l.patient_id as string),
  ),
];

export function splitAppointments(
  rows: readonly Appointment[],
  now: number,
): { upcoming: Appointment[]; past: Appointment[] } {
  const upcoming = rows
    .filter((a) => ACTIVE.includes(a.status) && Date.parse(a.ends_at) > now && !holdExpired(a, now))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const past = rows
    .filter((a) => !upcoming.includes(a))
    .sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at))
    .slice(0, 20);
  return { upcoming, past };
}
