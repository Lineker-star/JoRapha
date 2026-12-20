/**
 * Sync protocol v2 (playbook Step 4.1, migration 0032, Edge Function sync-ingest). Shared by both Expo apps.
 *
 * - Every operation carries a client-generated op_id and idempotency_key (OFF-004), created ONCE when the record is
 *   saved on the phone and sent unchanged on every retry.
 * - Batches hold at most 100 operations and 1 MB.
 * - The answer per operation is accepted, duplicate, rejected or conflict. Only accepted and duplicate-of-accepted
 *   count as received; everything else stays visible to the user (OFF-006, RULE-03).
 *
 * Keep SYNC_ENTITIES, SYNC_LIMITS and the statuses in step with supabase/functions/sync-ingest/protocol.ts
 * (a test checks it).
 */

export const SYNC_PROTOCOL_VERSION = 2 as const;
export const SYNC_SCHEMA_VERSION = 1 as const;
export const SYNC_LIMITS = { maxOps: 100, maxBytes: 1_048_576 } as const;

/**
 * Which app and version sends the batch (playbook 13.2), so sync-ingest can refuse a version below the minimum with
 * 426 UPDATE_REQUIRED. Keep in step with supabase/functions/sync-ingest/appVersion.ts.
 */
export const APP_VERSION_HEADER = 'x-jorapha-app-version';

export function appVersionHeader(
  app: 'patient' | 'chw',
  version: string | null | undefined,
): Record<string, string> {
  return version ? { [APP_VERSION_HEADER]: `${app}@${version}` } : {};
}

export const SYNC_ENTITIES = {
  household: ['insert', 'field_update'],
  patient_profile: ['field_update'],
  appointment_request: ['request'],
  visit: ['insert'],
} as const;
export type SyncEntity = keyof typeof SYNC_ENTITIES;
export type SyncAction = (typeof SYNC_ENTITIES)[SyncEntity][number];

export interface SyncOperation {
  op_id: string;
  device_id: string;
  idempotency_key: string;
  local_seq: number;
  schema_version: typeof SYNC_SCHEMA_VERSION;
  entity: SyncEntity;
  action: SyncAction;
  payload: Record<string, unknown>;
  /** Device clock, kept for information only: the server orders by its own received_at. */
  client_created_at: string;
  base_row_version?: number;
}

export type SyncStatus = 'accepted' | 'duplicate' | 'rejected' | 'conflict';

export interface SyncResult {
  op_id: string;
  status: SyncStatus;
  first_status?: 'accepted' | 'rejected' | 'conflict';
  reason_code: string | null;
  /** i18n key with what the user can do (sync.remedy.<CODE>). */
  remedy: string | null;
  entity_id?: string | null;
  row_version?: number | null;
  server_version?: number | null;
  review_id?: string | null;
  received_at?: string;
}

/** What the phone shows for one queued record (never "received" before the server said so). */
export type LocalSyncState = 'pending' | 'syncing' | 'synced' | 'rejected' | 'conflict';

export function isAllowed(entity: string, action: string): entity is SyncEntity {
  return (
    Object.hasOwn(SYNC_ENTITIES, entity) &&
    (SYNC_ENTITIES[entity as SyncEntity] as readonly string[]).includes(action)
  );
}

/** Builds an operation once; the caller stores it and resends it unchanged. */
export function createOperation(input: {
  deviceId: string;
  localSeq: number;
  entity: SyncEntity;
  action: SyncAction;
  payload: Record<string, unknown>;
  baseRowVersion?: number;
  now?: Date;
  uuid?: () => string;
}): SyncOperation {
  if (!isAllowed(input.entity, input.action)) {
    throw new Error(`unsupported operation ${input.entity}.${input.action}`);
  }
  const uuid = input.uuid ?? (() => crypto.randomUUID());
  return {
    op_id: uuid(),
    device_id: input.deviceId,
    idempotency_key: uuid(),
    local_seq: input.localSeq,
    schema_version: SYNC_SCHEMA_VERSION,
    entity: input.entity,
    action: input.action,
    payload: input.payload,
    client_created_at: (input.now ?? new Date()).toISOString(),
    ...(input.baseRowVersion !== undefined ? { base_row_version: input.baseRowVersion } : {}),
  };
}

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/**
 * Splits queued operations (oldest first) into batches of at most 100 operations and 1 MB. An operation too large on
 * its own is returned in `oversized` so the app can show it instead of retrying forever.
 */
export function makeBatches(ops: readonly SyncOperation[]): {
  batches: SyncOperation[][];
  oversized: SyncOperation[];
} {
  const sorted = [...ops].sort((a, b) => a.local_seq - b.local_seq);
  const envelopeBytes = byteLength({
    protocol: SYNC_PROTOCOL_VERSION,
    device_id: sorted[0]?.device_id,
    ops: [],
  });
  const batches: SyncOperation[][] = [];
  const oversized: SyncOperation[] = [];
  let current: SyncOperation[] = [];
  let size = envelopeBytes;
  for (const op of sorted) {
    const opBytes = byteLength(op) + 1;
    if (envelopeBytes + opBytes > SYNC_LIMITS.maxBytes) {
      oversized.push(op);
      continue;
    }
    if (current.length === SYNC_LIMITS.maxOps || size + opBytes > SYNC_LIMITS.maxBytes) {
      batches.push(current);
      current = [];
      size = envelopeBytes;
    }
    current.push(op);
    size += opBytes;
  }
  if (current.length) batches.push(current);
  return { batches, oversized };
}

/** The local state after the server's answer. A duplicate takes the state of the first answer. */
export function localStateFor(result: SyncResult): LocalSyncState {
  const status =
    result.status === 'duplicate' ? (result.first_status ?? 'rejected') : result.status;
  switch (status) {
    case 'accepted':
      return 'synced';
    case 'conflict':
      return 'conflict';
    default:
      return 'rejected';
  }
}

export type BatchOutcome =
  | { kind: 'results'; results: SyncResult[] }
  | { kind: 'retry' } // network or server trouble: keep the queue, back off
  | { kind: 'split' } // 413: send the batch again in two halves (one operation alone that is too big is "oversized")
  | { kind: 'reregister' } // DEVICE_UNKNOWN
  | { kind: 'wipe' } // DEVICE_REVOKED: erase local data and keys, sign out
  | { kind: 'signin' } // 401
  | { kind: 'blocked' }; // account not allowed or client bug: keep the queue, tell the user

/** Turns the HTTP answer of sync-ingest into what the app must do. Nothing is ever dropped from the queue here. */
export function interpretResponse(status: number, body: unknown): BatchOutcome {
  const error =
    typeof body === 'object' && body !== null && 'error' in body
      ? String((body as { error: unknown }).error)
      : null;
  if (status === 200 && typeof body === 'object' && body !== null && 'results' in body) {
    const results = (body as { results: unknown }).results;
    if (Array.isArray(results)) return { kind: 'results', results: results as SyncResult[] };
  }
  if (status === 401) return { kind: 'signin' };
  if (status === 403 && error === 'DEVICE_REVOKED') return { kind: 'wipe' };
  if (status === 403 && error === 'DEVICE_UNKNOWN') return { kind: 'reregister' };
  if (status === 413) return { kind: 'split' };
  if (status === 403 || status === 400) return { kind: 'blocked' };
  return { kind: 'retry' };
}

/** Exponential backoff with jitter: 5 s, 10 s, 20 s … capped at 15 minutes. */
export function nextRetryDelayMs(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(5_000 * 2 ** Math.max(0, attempt), 15 * 60_000);
  return Math.round(base * (0.75 + random() * 0.5));
}

/**
 * The state of every SENT operation after an answer. An operation the answer does not mention stays "pending": it is
 * never treated as received (OFF-006).
 */
export function applyResults(
  sent: readonly SyncOperation[],
  results: readonly SyncResult[],
): Map<string, { state: LocalSyncState; result: SyncResult | null }> {
  // Postgres answers uuids in lower case; a client id in upper case must still match its answer.
  const byId = new Map(results.map((r) => [r.op_id.toLowerCase(), r]));
  return new Map(
    sent.map((op) => {
      const r = byId.get(op.op_id.toLowerCase()) ?? null;
      return [op.op_id, { state: r ? localStateFor(r) : 'pending', result: r }];
    }),
  );
}

export const CONTACT_FIELDS = [
  'phone',
  'preferred_language',
  'village_or_quarter',
  'district',
  'region',
] as const;
export const IDENTITY_FIELDS = [
  'family_name',
  'given_names',
  'birth_date',
  'birth_date_precision',
  'sex',
] as const;

/**
 * A profile edit becomes up to two operations: contact fields (merged on the server against the values this phone
 * last saw, given in `previous`) and identity fields (always reviewed by records reviewers, never applied directly).
 */
export function splitProfileChange(input: {
  patientId: string;
  changes: Record<string, unknown>;
  previous: Record<string, unknown>;
  reason?: string;
}): Record<string, unknown>[] {
  const pick = (keys: readonly string[]) =>
    Object.fromEntries(Object.entries(input.changes).filter(([k]) => keys.includes(k)));
  const contact = pick(CONTACT_FIELDS);
  const identity = pick(IDENTITY_FIELDS);
  const out: Record<string, unknown>[] = [];
  if (Object.keys(contact).length) {
    out.push({
      patient_id: input.patientId,
      ...contact,
      previous: Object.fromEntries(Object.keys(contact).map((k) => [k, input.previous[k] ?? null])),
    });
  }
  if (Object.keys(identity).length) {
    out.push({
      patient_id: input.patientId,
      ...identity,
      ...(input.reason ? { reason: input.reason } : {}),
    });
  }
  return out;
}
