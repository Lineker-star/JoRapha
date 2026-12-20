import type { Slot } from '@jorapha/domain';
import { describe, expect, it } from 'vitest';

import {
  addItem,
  afterAnswers,
  appointmentIdOf,
  OUTBOX_MAX,
  parseOutbox,
  queuedRequest,
  withoutListed,
} from './outbox';

const slot: Slot = {
  slot_id: '00000000-0000-4000-8000-000000000001',
  starts_at: '2026-12-22T07:00:00+00:00',
  ends_at: '2026-12-22T07:30:00+00:00',
  channel: 'in_person',
  connectivity: 'none',
  practitioner_id: '00000000-0000-4000-8000-000000000002',
  practitioner_name: 'Dr Test',
  organization_name: 'Test Hospital',
  location_name: null,
  price_xaf: 2000,
  price_source: 'facility_approved',
  price_updated_at: '2026-12-01T07:00:00+00:00',
  specialty_code: null,
};

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const make = (appointment = uuid(), key = uuid()) =>
  queuedRequest({
    deviceId: 'device-1',
    slot,
    patientId: 'patient-1',
    ids: { appointment, key },
    forWho: null,
    now: new Date('2026-12-20T08:00:00Z'),
    uuid,
  });

describe('a request kept after a lost answer', () => {
  it('keeps the appointment id and the key it was first sent with', () => {
    const item = make('APPT-1', 'KEY-1');
    expect(item.op.entity).toBe('appointment_request');
    expect(item.op.action).toBe('request');
    expect(item.op.payload).toEqual({
      id: 'APPT-1',
      idempotency_key: 'KEY-1',
      slot_id: slot.slot_id,
      patient_id: 'patient-1',
      accepted_price_xaf: 2000,
    });
    expect(item.state).toBe('waiting');
    // The price is kept with its source and date, for the list (RULE-08).
    expect(item.slot.price_source).toBe('facility_approved');
    expect(item.slot.price_updated_at).toBe(slot.price_updated_at);
  });

  it('is kept once, and the list has a limit', () => {
    const item = make('appt-a');
    const items = addItem([], item);
    expect(addItem(items, make('APPT-A'))).toHaveLength(1);
    let full: ReturnType<typeof addItem> = [];
    for (let i = 0; i < OUTBOX_MAX; i++) full = addItem(full, make());
    expect(() => addItem(full, make())).toThrow();
  });
});

describe('the server answers', () => {
  it('takes out what was received, marks what was refused, and keeps what got no answer', () => {
    const a = make();
    const b = make();
    const c = make();
    const items = [a, b, c];
    const result = afterAnswers(
      items,
      items.map((i) => i.op),
      [
        { op_id: a.op.op_id.toUpperCase(), status: 'accepted', reason_code: null, remedy: null },
        {
          op_id: b.op.op_id,
          status: 'rejected',
          reason_code: 'SLOT_TAKEN',
          remedy: 'sync.remedy.SLOT_TAKEN',
        },
      ],
    );
    expect(result.received).toBe(1);
    expect(result.items.map(appointmentIdOf)).toEqual([appointmentIdOf(b), appointmentIdOf(c)]);
    expect(result.items[0]).toMatchObject({ state: 'rejected', reason: 'SLOT_TAKEN' });
    expect(result.items[1]).toMatchObject({ state: 'waiting', reason: null });
  });

  it('reads a repeat by its first answer', () => {
    const a = make();
    const b = make();
    const result = afterAnswers(
      [a, b],
      [a.op, b.op],
      [
        {
          op_id: a.op.op_id,
          status: 'duplicate',
          first_status: 'accepted',
          reason_code: null,
          remedy: null,
        },
        {
          op_id: b.op.op_id,
          status: 'duplicate',
          first_status: 'rejected',
          reason_code: null,
          remedy: null,
        },
      ],
    );
    expect(result.received).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ state: 'rejected', reason: 'NOT_ACCEPTED' });
  });

  it('keeps a request added while a send was on its way', () => {
    const a = make();
    const added = make();
    const result = afterAnswers(
      [a, added],
      [a.op],
      [{ op_id: a.op.op_id, status: 'accepted', reason_code: null, remedy: null }],
    );
    expect(result.items).toEqual([added]);
  });

  it('drops what the visits list already shows, whatever the letter case', () => {
    const a = make('appt-x');
    const b = make('appt-y');
    expect(withoutListed([a, b], ['APPT-X'])).toEqual([b]);
  });
});

describe('what is stored', () => {
  it('reads back what was written, and leaves out anything unreadable', () => {
    const a = make();
    expect(parseOutbox(JSON.stringify([a, { op: {} }, 'x']))).toEqual([a]);
    expect(parseOutbox('not json')).toEqual([]);
    expect(parseOutbox(null)).toEqual([]);
  });
});
