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
  reason_code: string | null;
  hold_expires_at: string;
  practitioner_name: string | null;
  organization_name: string;
  location_name: string | null;
  /** The server's answer: asked for or confirmed, not started, and this person may book for them. */
  can_cancel: boolean;
  /** The signed-in person's own visit. */
  mine: boolean;
}

export interface Caregiver {
  patient_id: string | null;
  effective: boolean;
  scopes: string[];
}

/** A request for another time, and the visit it would replace. */
export interface Move {
  appointment_id: string;
  replaced_appointment_id: string;
  replaced_starts_at: string;
  replaced_status: AppointmentStatus;
}

export interface Visits {
  rows: Appointment[];
  moves: Move[];
  /** Requests for another time could not be read: a visit may be about to change. */
  movesFailed: boolean;
  /** The server does not name some people this person may book for: their visits are missing here. */
  someHidden: boolean;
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

/** People this person may book for, whose visits the server does not let the app ask for. */
export const someHidden = (links: readonly Caregiver[]): boolean =>
  links.some((l) => l.effective && l.patient_id === null && l.scopes.includes('book_appointments'));

/** What to say about a change of time: on the request, the visit it would replace; on that visit, that it is asked. */
export function moveOf(
  a: Appointment,
  visits: Pick<Visits, 'rows' | 'moves'>,
  now: number,
): { kind: 'replaces'; when: string } | { kind: 'pending' } | null {
  if (a.status === 'requested') {
    const move = visits.moves.find((m) => m.appointment_id === a.appointment_id);
    return move?.replaced_status === 'confirmed' && !holdExpired(a, now)
      ? { kind: 'replaces', when: move.replaced_starts_at }
      : null;
  }
  const asked = visits.moves.some(
    (m) =>
      m.replaced_appointment_id === a.appointment_id &&
      visits.rows.some(
        (r) =>
          r.appointment_id === m.appointment_id && r.status === 'requested' && !holdExpired(r, now),
      ),
  );
  return a.status === 'confirmed' && asked ? { kind: 'pending' } : null;
}

/**
 * Whether another time may be asked for. Not while one is asked already, nor when those requests could not be read:
 * a second request would be refused, and the person would not know why.
 */
export const canMove = (a: Appointment, visits: Visits, now: number): boolean =>
  a.can_cancel &&
  a.status === 'confirmed' &&
  Date.parse(a.starts_at) > now &&
  !visits.movesFailed &&
  moveOf(a, visits, now) === null;

/** A remote visit that the clinician has accepted. When the room opens is decided by the website and the server. */
export const joinable = (a: Appointment): boolean =>
  a.channel !== 'in_person' &&
  (a.status === 'confirmed' || a.status === 'checked_in' || a.status === 'in_progress');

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
