import { describe, expect, it } from 'vitest';

import { type Appointment, holdExpired, peopleHelped, splitAppointments } from './appointments';

const now = Date.parse('2026-12-16T10:00:00Z');
const visit = (id: string, over: Partial<Appointment> = {}): Appointment => ({
  appointment_id: id,
  patient_name: 'Test Patient',
  starts_at: '2026-12-17T08:00:00Z',
  ends_at: '2026-12-17T08:30:00Z',
  channel: 'in_person',
  status: 'confirmed',
  hold_expires_at: '2026-12-17T07:00:00Z',
  practitioner_name: 'Dr Test',
  organization_name: 'Test Hospital',
  location_name: null,
  mine: true,
  ...over,
});

describe('appointments', () => {
  it('puts the soonest visit first and keeps finished ones apart', () => {
    const { upcoming, past } = splitAppointments(
      [
        visit('later', { starts_at: '2026-12-20T08:00:00Z', ends_at: '2026-12-20T08:30:00Z' }),
        visit('soon'),
        visit('cancelled', { status: 'cancelled' }),
        visit('over', { starts_at: '2026-12-15T08:00:00Z', ends_at: '2026-12-15T08:30:00Z' }),
      ],
      now,
    );
    expect(upcoming.map((a) => a.appointment_id)).toEqual(['soon', 'later']);
    expect(past.map((a) => a.appointment_id)).toEqual(['cancelled', 'over']);
  });

  it('never shows a request nobody answered in time as a coming visit', () => {
    const late = visit('late', { status: 'requested', hold_expires_at: '2026-12-16T09:59:00Z' });
    expect(holdExpired(late, now)).toBe(true);
    expect(splitAppointments([late], now).upcoming).toEqual([]);
    expect(holdExpired(visit('confirmed'), now)).toBe(false);
  });

  it('asks only for the people this person may help now, once each', () => {
    expect(
      peopleHelped([
        { patient_id: 'a', effective: true, scopes: ['view_record'] },
        { patient_id: 'a', effective: true, scopes: ['book_appointments'] },
        { patient_id: 'b', effective: false, scopes: ['view_record'] },
        { patient_id: 'c', effective: true, scopes: ['receive_notifications'] },
        { patient_id: null, effective: true, scopes: ['view_record'] },
      ]),
    ).toEqual(['a']);
  });
});
