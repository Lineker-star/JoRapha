import { describe, expect, it } from 'vitest';

import {
  type CrudEntryLike,
  MissingOperationIdError,
  reasonKey,
  stateFromResult,
  toIngestOperation,
  toSyncOperation,
  toVisitOperation,
  UnsupportedOperationError,
} from './households';

const ctx = { deviceId: 'dev-1', newOperationId: () => 'generated-op-id' };

describe('toIngestOperation', () => {
  it('maps a PUT to an insert with only household fields', () => {
    const entry: CrudEntryLike = {
      op: 'PUT',
      table: 'households',
      id: 'h-1',
      clientId: 7,
      opData: {
        catchment_id: 'c-1',
        name_or_head: 'Household One',
        member_count: 5,
        lat: 4.58,
        lng: 13.68,
        client_created_at: '2026-11-26T10:00:00Z',
        row_version: 3,
        op_id: 'op-uuid-1',
        unrelated: 'dropped',
      },
    };
    const op = toIngestOperation(entry, ctx);
    expect(op).toMatchObject({
      op_id: 'op-uuid-1',
      op: 'insert',
      entity_id: 'h-1',
      local_sequence: 7,
      schema_version: 1,
      base_row_version: null,
      client_created_at: '2026-11-26T10:00:00Z',
      data: {
        catchment_id: 'c-1',
        name_or_head: 'Household One',
        member_count: 5,
        lat: 4.58,
        lng: 13.68,
      },
    });
    expect(op.data).not.toHaveProperty('unrelated');
    expect(op.data).not.toHaveProperty('row_version');
  });

  it('derives the idempotency key from the persisted op_id, not from the local counter', () => {
    const entry: CrudEntryLike = {
      op: 'PUT',
      table: 'households',
      id: 'h-1',
      clientId: 42,
      opData: { op_id: 'op-uuid-42' },
    };
    expect(toIngestOperation(entry, ctx).idempotency_key).toBe('dev-1:op-uuid-42');
    // After a local reset the counter restarts; a new write with a new op_id gets a new key.
    const afterReset: CrudEntryLike = {
      ...entry,
      id: 'h-2',
      clientId: 42,
      opData: { op_id: 'op-uuid-new' },
    };
    expect(toIngestOperation(afterReset, ctx).idempotency_key).not.toBe(
      toIngestOperation(entry, ctx).idempotency_key,
    );
  });

  it('refuses a write without op_id', () => {
    expect(() =>
      toIngestOperation({ op: 'PUT', table: 'households', id: 'h', clientId: 1, opData: {} }, ctx),
    ).toThrow(MissingOperationIdError);
  });

  it('maps a PATCH to a field update carrying the base row version', () => {
    const entry: CrudEntryLike = {
      op: 'PATCH',
      table: 'households',
      id: 'h-1',
      clientId: 8,
      opData: { member_count: 6, base_row_version: 2, op_id: 'op-uuid-8' },
    };
    expect(toIngestOperation(entry, ctx)).toMatchObject({
      op: 'field_update',
      base_row_version: 2,
      data: { member_count: 6 },
    });
  });

  it('refuses deletes and other tables', () => {
    expect(() =>
      toIngestOperation({ op: 'DELETE', table: 'households', id: 'h', clientId: 1 }, ctx),
    ).toThrow(UnsupportedOperationError);
    expect(() =>
      toIngestOperation({ op: 'PUT', table: 'patients', id: 'p', clientId: 1 }, ctx),
    ).toThrow(UnsupportedOperationError);
  });
});

describe('stateFromResult', () => {
  it('shows synced only after the server applied the operation', () => {
    const base = { op_id: 'o', entity_id: 'h', reason_code: null, row_version: 1 };
    expect(stateFromResult({ ...base, state: 'applied' })).toBe('synced');
    expect(stateFromResult({ ...base, state: 'rejected', reason_code: 'NOT_IN_CATCHMENT' })).toBe(
      'rejected',
    );
    expect(stateFromResult({ ...base, state: 'conflict', reason_code: 'STALE_VERSION' })).toBe(
      'conflict',
    );
  });
});

describe('reasonKey', () => {
  it('maps known reason codes to i18n keys and unknown ones to a fallback', () => {
    expect(reasonKey('NOT_IN_CATCHMENT')).toBe('sync.reason.NOT_IN_CATCHMENT');
    expect(reasonKey('SOMETHING_NEW')).toBe('sync.reason.UNKNOWN');
    expect(reasonKey(null)).toBeNull();
  });
});

describe('household operations for protocol v2', () => {
  const device = '00000000-0000-4000-8000-0000000000d1';
  const id = '00000000-0000-4000-8000-0000000000a1';
  const opId = '00000000-0000-4000-8000-0000000000b1';

  it('keeps the op id and idempotency key persisted at write time', () => {
    const op = toSyncOperation(
      {
        op: 'PATCH',
        table: 'households',
        id,
        clientId: 7,
        opData: {
          op_id: opId,
          base_row_version: 3,
          member_count: 4,
          client_created_at: '2026-12-01T08:00:00Z',
        },
      },
      { deviceId: device },
    );
    expect(op).toEqual({
      op_id: opId,
      device_id: device,
      idempotency_key: `${device}:${opId}`,
      local_seq: 7,
      schema_version: 1,
      entity: 'household',
      action: 'field_update',
      payload: { id, member_count: 4 },
      client_created_at: '2026-12-01T08:00:00Z',
      base_row_version: 3,
    });
  });

  it('refuses deletes and writes without an op id, like v1', () => {
    expect(() =>
      toSyncOperation({ op: 'DELETE', table: 'households', id, clientId: 1 }, { deviceId: device }),
    ).toThrow(UnsupportedOperationError);
    expect(() =>
      toSyncOperation(
        { op: 'PUT', table: 'households', id, clientId: 1, opData: {} },
        { deviceId: device },
      ),
    ).toThrow(UnsupportedOperationError);
    // No device time recorded at write time: never invented at send time.
    expect(() =>
      toSyncOperation(
        { op: 'PUT', table: 'households', id, clientId: 1, opData: { op_id: opId } },
        { deviceId: device },
      ),
    ).toThrow(UnsupportedOperationError);
  });
});

describe('visit operations for protocol v2', () => {
  const device = '00000000-0000-4000-8000-0000000000d1';
  const id = '00000000-0000-4000-8000-0000000000e1';
  const opId = '00000000-0000-4000-8000-0000000000f1';
  const base = {
    op_id: opId,
    client_created_at: '2026-12-11T08:00:00Z',
    household_id: 'h1',
    activity_code: 'household_visit',
    form_id: 'f1',
    answers: '{"convulsions":true}',
    referral_requested: 1,
    visited_at: '2026-12-11T08:00:00Z',
  };

  it('maps a queued visit with its answers, never danger signs from the phone', () => {
    const op = toVisitOperation(
      { op: 'PUT', table: 'visits', id, clientId: 3, opData: base },
      { deviceId: device },
    );
    expect(op.entity).toBe('visit');
    expect(op.idempotency_key).toBe(`${device}:${opId}`);
    expect(op.payload).toEqual({
      id,
      household_id: 'h1',
      activity_code: 'household_visit',
      form_id: 'f1',
      answers: { convulsions: true },
      referral_requested: true,
      visited_at: '2026-12-11T08:00:00Z',
    });
    expect('danger_signs' in op.payload).toBe(false);
  });

  it('refuses changes, deletes and rows without op id or device time', () => {
    expect(() =>
      toVisitOperation(
        { op: 'PATCH', table: 'visits', id, clientId: 1, opData: base },
        { deviceId: device },
      ),
    ).toThrow(UnsupportedOperationError);
    expect(() =>
      toVisitOperation(
        { op: 'PUT', table: 'visits', id, clientId: 1, opData: { ...base, op_id: undefined } },
        { deviceId: device },
      ),
    ).toThrow(UnsupportedOperationError);
    expect(() =>
      toVisitOperation(
        {
          op: 'PUT',
          table: 'visits',
          id,
          clientId: 1,
          opData: { ...base, client_created_at: undefined },
        },
        { deviceId: device },
      ),
    ).toThrow(UnsupportedOperationError);
  });
});
