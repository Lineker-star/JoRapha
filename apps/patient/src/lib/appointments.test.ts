import { describe, expect, it } from 'vitest';

import {
  type Appointment,
  canMove,
  holdExpired,
  joinable,
  moveOf,
  peopleHelped,
  someHidden,
  splitAppointments,
} from './appointments';

const now = Date.parse('2026-12-16T10:00:00Z');
const visit = (id: string, over: Partial<Appointment> = {}): Appointment => ({
  appointment_id: id,
  patient_name: 'Test Patient',
  starts_at: '2026-12-17T08:00:00Z',
  ends_at: '2026-12-17T08:30:00Z',
  channel: 'in_person',
  status: 'confirmed',
  reason_code: null,
  hold_expires_at: '2026-12-17T07:00:00Z',
  practitioner_name: 'Dr Test',
  organization_name: 'Test Hospital',
  location_name: null,
  can_cancel: true,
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

  it('says when the visits of somebody this person may book for are missing', () => {
    const link = { patient_id: null, effective: true, scopes: ['book_appointments'] };
    expect(someHidden([link])).toBe(true);
    expect(someHidden([{ ...link, effective: false }])).toBe(false);
    expect(someHidden([{ ...link, patient_id: 'a' }])).toBe(false);
    expect(someHidden([{ ...link, scopes: ['receive_notifications'] }])).toBe(false);
  });

  it('links a request for another time to the visit it would replace, until nobody answers', () => {
    const old = visit('old');
    const asked = visit('new', {
      status: 'requested',
      starts_at: '2026-12-18T08:00:00Z',
      ends_at: '2026-12-18T08:30:00Z',
    });
    const visits = {
      rows: [old, asked, visit('other')],
      moves: [
        {
          appointment_id: 'new',
          replaced_appointment_id: 'old',
          replaced_starts_at: old.starts_at,
          replaced_status: 'confirmed' as const,
        },
      ],
    };
    expect(moveOf(asked, visits, now)).toEqual({ kind: 'replaces', when: old.starts_at });
    expect(moveOf(old, visits, now)).toEqual({ kind: 'pending' });
    expect(moveOf(visit('other'), visits, now)).toBeNull();
    const late = Date.parse('2026-12-17T07:00:00Z');
    expect(moveOf(asked, visits, late)).toBeNull();
    expect(moveOf(old, visits, late)).toBeNull();
  });

  it('offers another time only for a confirmed visit that is not being moved already', () => {
    const none = { rows: [], moves: [], movesFailed: false, someHidden: false };
    expect(canMove(visit('a'), none, now)).toBe(true);
    expect(canMove(visit('a', { status: 'requested' }), none, now)).toBe(false);
    expect(canMove(visit('a', { can_cancel: false }), none, now)).toBe(false);
    expect(canMove(visit('a'), { ...none, movesFailed: true }, now)).toBe(false);
    expect(canMove(visit('a'), none, Date.parse('2026-12-17T08:00:00Z'))).toBe(false);
    const asked = visit('new', { status: 'requested' });
    const moves = [
      {
        appointment_id: 'new',
        replaced_appointment_id: 'a',
        replaced_starts_at: '2026-12-17T08:00:00Z',
        replaced_status: 'confirmed' as const,
      },
    ];
    expect(canMove(visit('a'), { ...none, rows: [asked], moves }, now)).toBe(false);
  });

  it('offers to join only accepted remote visits', () => {
    expect(joinable(visit('a', { channel: 'video' }))).toBe(true);
    expect(joinable(visit('a', { channel: 'video', status: 'requested' }))).toBe(false);
    expect(joinable(visit('a'))).toBe(false);
  });
});
