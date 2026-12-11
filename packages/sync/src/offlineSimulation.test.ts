import { describe, expect, it } from 'vitest';

import {
  applyResults,
  createOperation,
  interpretResponse,
  makeBatches,
  type SyncOperation,
  type SyncResult,
} from './protocol';

/*
 * Step 4.4 offline fault suite, client side (tests/offline/README.md, scenarios 1–5 and 8). The real queue code
 * (makeBatches, interpretResponse, applyResults) talks to a fake server with the database's idempotency rules, over a
 * network that fails in the ways the field does. Pass: no acknowledged local transaction lost, no duplicate event.
 * OFFLINE_SIM_ROUNDS raises the number of random rounds (the nightly run uses 500).
 */

const ROUNDS = Number(process.env.OFFLINE_SIM_ROUNDS ?? 40);

/** Small seeded PRNG (mulberry32) so a failure can be replayed from its seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The server's rules: an op id is applied once; a resend of the same op answers duplicate of the first answer. */
class FakeServer {
  readonly applied = new Map<string, { status: 'accepted' | 'rejected'; payload: string }>();
  readonly appliedPerEntity = new Map<string, number>();

  receive(ops: SyncOperation[]): SyncResult[] {
    return ops.map((op) => {
      const fingerprint = JSON.stringify([op.entity, op.action, op.payload]);
      const existing = this.applied.get(op.op_id);
      if (existing) {
        return existing.payload === fingerprint
          ? {
              op_id: op.op_id,
              status: 'duplicate',
              first_status: existing.status,
              reason_code: null,
              remedy: null,
            }
          : {
              op_id: op.op_id,
              status: 'rejected',
              reason_code: 'IDEMPOTENCY_MISMATCH',
              remedy: 'x',
            };
      }
      if (op.schema_version !== 1) {
        this.applied.set(op.op_id, { status: 'rejected', payload: fingerprint });
        return {
          op_id: op.op_id,
          status: 'rejected',
          reason_code: 'UNSUPPORTED_SCHEMA_VERSION',
          remedy: 'x',
        };
      }
      this.applied.set(op.op_id, { status: 'accepted', payload: fingerprint });
      const entity = String(op.payload.id);
      this.appliedPerEntity.set(entity, (this.appliedPerEntity.get(entity) ?? 0) + 1);
      return { op_id: op.op_id, status: 'accepted', reason_code: null, remedy: null };
    });
  }
}

type Fault =
  'none' | 'drop-request' | 'drop-answer' | 'duplicate-answer' | 'partial-answer' | 'server-error';

/** The durable local queue (survives an app kill): an operation leaves it only with an answer for it. */
class Phone {
  readonly queue = new Map<
    string,
    { op: SyncOperation; state: 'pending' | 'synced' | 'rejected' | 'conflict' }
  >();
  private seq = 0;
  constructor(
    private readonly random: () => number,
    private readonly clockDriftHours: number,
  ) {}

  save(n: number): SyncOperation {
    this.seq += 1;
    const op = createOperation({
      deviceId: 'device-1',
      localSeq: this.seq,
      entity: 'household',
      action: 'insert',
      payload: { id: `household-${n}`, catchment_id: 'c1', name_or_head: `Household ${n}` },
      now: new Date(Date.UTC(2026, 11, 11) + this.clockDriftHours * 3_600_000),
      uuid: () => `${n}-${this.seq}-${Math.floor(this.random() * 1e9)}`,
    });
    this.queue.set(op.op_id, { op, state: 'pending' });
    return op;
  }

  pending(): SyncOperation[] {
    return [...this.queue.values()].filter((q) => q.state === 'pending').map((q) => q.op);
  }

  /** One sync attempt over a faulty network. Returns false when the attempt failed as a whole. */
  sync(server: FakeServer, fault: Fault): boolean {
    const { batches } = makeBatches(this.pending());
    for (const batch of batches) {
      if (fault === 'drop-request') return false; // never reached the server
      if (fault === 'server-error') {
        if (interpretResponse(503, { error: 'RETRY_LATER' }).kind !== 'retry')
          throw new Error('503 must retry');
        return false;
      }
      const results = server.receive(batch);
      if (fault === 'drop-answer') return false; // applied on the server, answer lost (app killed mid-batch)
      const delivered =
        fault === 'partial-answer' ? results.slice(0, Math.floor(results.length / 2)) : results;
      const answer = interpretResponse(200, { results: delivered });
      if (answer.kind !== 'results') throw new Error('expected results');
      const states = applyResults(batch, answer.results);
      if (fault === 'duplicate-answer') applyResults(batch, answer.results); // the same answer twice changes nothing
      for (const [opId, { state }] of states) {
        const entry = this.queue.get(opId)!;
        if (state !== 'syncing') entry.state = state === 'pending' ? 'pending' : state;
      }
    }
    return true;
  }
}

const FAULTS: Fault[] = [
  'none',
  'drop-request',
  'drop-answer',
  'duplicate-answer',
  'partial-answer',
  'server-error',
];

describe('offline fault suite (client side)', () => {
  it('airplane mode: everything saved offline stays pending, then all of it syncs once (scenario 1)', () => {
    const server = new FakeServer();
    const phone = new Phone(rng(1), 0);
    for (let n = 0; n < 250; n += 1) phone.save(n);
    for (let i = 0; i < 5; i += 1) expect(phone.sync(server, 'drop-request')).toBe(false);
    expect(phone.pending()).toHaveLength(250);
    expect(phone.sync(server, 'none')).toBe(true);
    expect(phone.pending()).toHaveLength(0);
    expect([...server.appliedPerEntity.values()].every((c) => c === 1)).toBe(true);
    expect(server.appliedPerEntity.size).toBe(250);
  });

  it('app killed mid-batch: the resend is answered duplicate and the record exists once (scenario 4)', () => {
    const server = new FakeServer();
    const phone = new Phone(rng(2), 0);
    for (let n = 0; n < 30; n += 1) phone.save(n);
    expect(phone.sync(server, 'drop-answer')).toBe(false);
    // The app restarts: the durable queue still holds every operation as pending (nothing was acknowledged).
    expect(phone.pending()).toHaveLength(30);
    expect(phone.sync(server, 'none')).toBe(true);
    expect(phone.pending()).toHaveLength(0);
    expect([...phone.queue.values()].every((q) => q.state === 'synced')).toBe(true);
    expect([...server.appliedPerEntity.values()].every((c) => c === 1)).toBe(true);
  });

  it('device clock ±48 h changes nothing (scenario 5)', () => {
    for (const drift of [-48, 48]) {
      const server = new FakeServer();
      const phone = new Phone(rng(3), drift);
      for (let n = 0; n < 20; n += 1) phone.save(n);
      expect(phone.sync(server, 'none')).toBe(true);
      expect(phone.pending()).toHaveLength(0);
      expect(server.appliedPerEntity.size).toBe(20);
    }
  });

  it('schema version mismatch: refused with a reason, never dropped silently, never applied (scenario 8)', () => {
    const server = new FakeServer();
    const phone = new Phone(rng(4), 0);
    const op = phone.save(1);
    (op as { schema_version: number }).schema_version = 2; // written by a newer app build
    phone.queue.set(op.op_id, { op, state: 'pending' });
    expect(phone.sync(server, 'none')).toBe(true);
    expect(phone.queue.get(op.op_id)?.state).toBe('rejected');
    expect(server.appliedPerEntity.size).toBe(0);
  });

  it(`intermittent network, duplicates and partial answers: ${String(ROUNDS)} random rounds (scenarios 2 and 3)`, () => {
    for (let seed = 1; seed <= ROUNDS; seed += 1) {
      const random = rng(seed);
      const server = new FakeServer();
      const phone = new Phone(random, 0);
      let saved = 0;
      // Records are saved while the network toggles (every "10 s" step is one attempt).
      for (let step = 0; step < 60; step += 1) {
        const newRecords = Math.floor(random() * 4);
        for (let k = 0; k < newRecords; k += 1) phone.save(saved++);
        const online = step % 2 === 0; // toggled every step
        const fault = online ? FAULTS[Math.floor(random() * FAULTS.length)]! : 'drop-request';
        phone.sync(server, fault);
      }
      for (let i = 0; i < 10 && phone.pending().length > 0; i += 1) phone.sync(server, 'none');
      const where = `seed ${String(seed)}`;
      // No acknowledged local transaction lost: every saved record reached the server and is synced on the phone.
      expect(phone.queue.size, where).toBe(saved);
      expect(phone.pending(), where).toHaveLength(0);
      expect(server.appliedPerEntity.size, where).toBe(saved);
      // No duplicate event: each record applied exactly once.
      expect(
        [...server.appliedPerEntity.values()].every((c) => c === 1),
        where,
      ).toBe(true);
    }
  });
});
