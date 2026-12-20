import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  applyResults,
  createOperation,
  interpretResponse,
  isAllowed,
  localStateFor,
  makeBatches,
  nextRetryDelayMs,
  splitProfileChange,
  SYNC_ENTITIES,
  SYNC_LIMITS,
  type SyncOperation,
} from './protocol';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const op = (seq: number, payload: Record<string, unknown> = {}): SyncOperation =>
  createOperation({
    deviceId: '00000000-0000-4000-8000-0000000000d1',
    localSeq: seq,
    entity: 'household',
    action: 'insert',
    payload,
    uuid,
    now: new Date('2026-12-11T10:00:00Z'),
  });

describe('sync protocol v2', () => {
  it('creates an operation once with its own id and idempotency key', () => {
    const a = op(1);
    expect(a.op_id).not.toBe(a.idempotency_key);
    expect(a.schema_version).toBe(1);
    expect(a.client_created_at).toBe('2026-12-11T10:00:00.000Z');
    expect(() =>
      createOperation({
        deviceId: 'd',
        localSeq: 1,
        entity: 'household',
        action: 'request' as never,
        payload: {},
      }),
    ).toThrow();
    expect(isAllowed('clinical_note', 'insert')).toBe(false);
  });

  it('batches at most 100 operations, oldest first', () => {
    const ops = Array.from({ length: 250 }, (_, i) => op(250 - i));
    const { batches, oversized } = makeBatches(ops);
    expect(batches.map((b) => b.length)).toEqual([100, 100, 50]);
    expect(batches[0]![0]!.local_seq).toBe(1);
    expect(oversized).toEqual([]);
  });

  it('keeps each batch under 1 MB and isolates an operation too large on its own', () => {
    const big = 'x'.repeat(300_000);
    const ops = [
      op(1, { note: big }),
      op(2, { note: big }),
      op(3, { note: big }),
      op(4, { note: big }),
    ];
    const huge = op(5, { note: 'y'.repeat(SYNC_LIMITS.maxBytes) });
    const { batches, oversized } = makeBatches([...ops, huge]);
    expect(batches.map((b) => b.length)).toEqual([3, 1]);
    for (const b of batches) {
      expect(new TextEncoder().encode(JSON.stringify(b)).length).toBeLessThan(SYNC_LIMITS.maxBytes);
    }
    expect(oversized.map((o) => o.local_seq)).toEqual([5]);
  });

  it('shows a record as synced only when the server accepted it', () => {
    expect(localStateFor({ op_id: 'a', status: 'accepted', reason_code: null, remedy: null })).toBe(
      'synced',
    );
    expect(
      localStateFor({
        op_id: 'a',
        status: 'duplicate',
        first_status: 'accepted',
        reason_code: null,
        remedy: null,
      }),
    ).toBe('synced');
    expect(
      localStateFor({
        op_id: 'a',
        status: 'duplicate',
        first_status: 'conflict',
        reason_code: 'IDENTITY_REVIEW',
        remedy: null,
      }),
    ).toBe('conflict');
    expect(
      localStateFor({ op_id: 'a', status: 'duplicate', reason_code: null, remedy: null }),
    ).toBe('rejected');
    expect(
      localStateFor({
        op_id: 'a',
        status: 'rejected',
        reason_code: 'NOT_IN_CATCHMENT',
        remedy: 'x',
      }),
    ).toBe('rejected');
  });

  it('turns HTTP answers into actions and never drops the queue', () => {
    expect(interpretResponse(200, { results: [] })).toEqual({ kind: 'results', results: [] });
    expect(interpretResponse(403, { error: 'DEVICE_REVOKED' }).kind).toBe('wipe');
    expect(interpretResponse(403, { error: 'DEVICE_UNKNOWN' }).kind).toBe('reregister');
    expect(interpretResponse(401, {}).kind).toBe('signin');
    expect(interpretResponse(503, { error: 'RETRY_LATER' }).kind).toBe('retry');
    expect(interpretResponse(0, null).kind).toBe('retry');
    expect(interpretResponse(400, { error: 'INVALID_ENVELOPE' }).kind).toBe('blocked');
    expect(interpretResponse(413, { error: 'BATCH_TOO_LARGE' }).kind).toBe('split');
  });

  it('backs off exponentially, capped at 15 minutes', () => {
    expect(nextRetryDelayMs(0, () => 0.5)).toBe(5_000);
    expect(nextRetryDelayMs(3, () => 0.5)).toBe(40_000);
    expect(nextRetryDelayMs(20, () => 0.5)).toBe(900_000);
  });

  it('matches the Edge Function and the database', () => {
    const edge = readFileSync(
      new URL('../../../supabase/functions/sync-ingest/protocol.ts', import.meta.url),
      'utf8',
    );
    const sql = readFileSync(
      new URL('../../../supabase/migrations/0032_sync_protocol.sql', import.meta.url),
      'utf8',
    );
    const visitSql = readFileSync(
      new URL('../../../supabase/migrations/0034_chw_visits.sql', import.meta.url),
      'utf8',
    );
    for (const [entity, actions] of Object.entries(SYNC_ENTITIES)) {
      expect(edge).toContain(`${entity}: [${actions.map((a) => `'${a}'`).join(', ')}]`);
      expect(sql + visitSql).toContain(`v_entity = '${entity}'`);
    }
    expect(edge).toContain(`maxOps: ${SYNC_LIMITS.maxOps}`);
    expect(edge).toContain('maxBytes: 1_048_576');
  });

  it('keeps an operation with no answer pending', () => {
    const a = op(1);
    const b = op(2);
    const states = applyResults(
      [a, b],
      [{ op_id: a.op_id, status: 'accepted', reason_code: null, remedy: null }],
    );
    expect(states.get(a.op_id)?.state).toBe('synced');
    expect(states.get(b.op_id)?.state).toBe('pending');
  });

  it('matches an answer whatever the case of the client op id', () => {
    const upper = { ...op(9), op_id: 'ABCDEF00-0000-4000-8000-000000000009' };
    const states = applyResults(
      [upper],
      [{ op_id: upper.op_id.toLowerCase(), status: 'accepted', reason_code: null, remedy: null }],
    );
    expect(states.get(upper.op_id)?.state).toBe('synced');
  });

  it('splits a profile edit into contact (with previous values) and identity operations', () => {
    const ops = splitProfileChange({
      patientId: 'p',
      changes: { phone: '+237690000001', family_name: 'New' },
      previous: { phone: '+237690000000' },
      reason: 'typo',
    });
    expect(ops).toEqual([
      { patient_id: 'p', phone: '+237690000001', previous: { phone: '+237690000000' } },
      { patient_id: 'p', family_name: 'New', reason: 'typo' },
    ]);
  });

  it('has a FR/EN remedy text for every code the database can send', () => {
    // The newest migration that defines private.sync_reason holds the current list.
    const dir = new URL('../../../supabase/migrations/', import.meta.url);
    const latest = readdirSync(dir)
      .filter((name) => name.endsWith('.sql'))
      .sort()
      .map((name) => readFileSync(new URL(name, dir), 'utf8'))
      .filter((text) => text.includes('function private.sync_reason'))
      .pop();
    const sql = latest ?? '';
    const list = /= any \(array\[([^\]]+)\]\)/.exec(sql)?.[1] ?? '';
    const codes = [...list.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]!);
    expect(codes.length).toBeGreaterThan(20);
    for (const lang of ['en', 'fr']) {
      const json = JSON.parse(
        readFileSync(new URL(`../../i18n/locales/${lang}.json`, import.meta.url), 'utf8'),
      ) as { sync: { remedy: Record<string, string> } };
      for (const code of [...codes, 'WRONG_DEVICE'])
        expect(json.sync.remedy[code], `${lang} ${code}`).toBeTruthy();
    }
  });
});
