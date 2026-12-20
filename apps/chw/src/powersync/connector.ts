import type {
  AbstractPowerSyncDatabase,
  CrudEntry,
  PowerSyncBackendConnector,
  PowerSyncCredentials,
} from '@powersync/react-native';
import Constants from 'expo-constants';
import {
  applyResults,
  appVersionHeader,
  interpretResponse,
  nextRetryDelayMs,
  SYNC_PROTOCOL_VERSION,
  type SyncOperation,
  type SyncState,
  toSyncOperation,
  toVisitOperation,
  UnsupportedOperationError,
  VISIT_TABLE,
} from '@jorapha/sync';

import { isAuthRefreshDiscardedError, isAuthRetryableFetchError } from '@supabase/supabase-js';

import { config, syncIngestUrl } from '../config';
import { fetchWithTimeout } from '../lib/fetchWithTimeout';
import { readStoredUserId, supabase } from '../lib/supabase';
import { classifyRefreshFailure, shouldRefresh } from '../lib/tokenPolicy';

/** Anything that can run a statement: the database or an open write transaction. */
interface Executor {
  execute(sql: string, params?: unknown[]): Promise<unknown>;
}

export type StatusTable = 'household_sync_status' | 'visit_sync_status';

export async function setStatus(
  db: Executor,
  id: string,
  state: SyncState,
  reasonCode: string | null = null,
  label: string | null = null,
  table: StatusTable = 'household_sync_status',
): Promise<void> {
  // PowerSync exposes every table (local-only ones too) as a SQLite VIEW, and SQLite refuses
  // INSERT … ON CONFLICT on a view: the upsert made every household save fail and roll back (emulator,
  // 2026-11-27). Insert-if-missing then update works through the views' INSTEAD OF triggers.
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO ${table} (id, state, reason_code, label, updated_at)
     SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE id = ?)`,
    [id, state, reasonCode, label, now, id],
  );
  await db.execute(
    `UPDATE ${table}
        SET state = ?, reason_code = ?, label = coalesce(?, label), updated_at = ?
      WHERE id = ?`,
    [state, reasonCode, label, now, id],
  );
}

function statusTableOf(table: string): StatusTable {
  return table === VISIT_TABLE ? 'visit_sync_status' : 'household_sync_status';
}

/** The refresh token was rejected by the server: the user must sign in again (the local queue is kept). */
export class SessionInvalidError extends Error {
  constructor() {
    super('SESSION_INVALID');
  }
}

const MIN_REFRESH_INTERVAL_MS = 60_000;
const uploadFetch = fetchWithTimeout(45_000);
let lastIssuedToken: string | null = null;
// Refused or failed batches back off (5 s doubling, max 15 min) instead of PowerSync's fixed short retry.
let failedAttempts = 0;
let nextUploadAt = 0;
/** "Sync now" and the app coming back to the screen end any back-off. */
export function resetBackoff(): void {
  failedAttempts = 0;
  nextUploadAt = 0;
}
function backOff(): void {
  nextUploadAt = Date.now() + nextRetryDelayMs(failedAttempts);
  failedAttempts += 1;
}
let lastRefreshAt: number | null = null;

/**
 * Access token for PowerSync and sync-ingest. Refreshes with the server only when shouldRefresh says so
 * (src/lib/tokenPolicy.ts): not on every call, never more than once a minute. Offline, the stored session is kept
 * and the request is retried later. Returns null when signed out; throws SessionInvalidError when the server
 * rejected the refresh token, so PowerSync reports a sync error instead of looping on an expired token.
 */
export async function accessToken(force = false): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const stored = data.session?.access_token ?? null;
  if (!stored) {
    // Still signed in on this phone, but the expired token could not be refreshed (offline): retry later.
    if (await readStoredUserId()) throw new Error('session not refreshed yet: offline');
    return null;
  }
  const now = Date.now();
  if (
    !shouldRefresh({
      storedToken: stored,
      lastIssuedToken,
      force,
      now,
      lastRefreshAt,
      minIntervalMs: MIN_REFRESH_INTERVAL_MS,
    })
  ) {
    lastIssuedToken = stored;
    return stored;
  }
  lastRefreshAt = now;
  const refreshed = await supabase.auth.refreshSession();
  if (refreshed.data.session) {
    console.warn('[auth] token refreshed');
    lastIssuedToken = refreshed.data.session.access_token;
    return lastIssuedToken;
  }
  const failure = refreshed.error
    ? classifyRefreshFailure({
        retryable: isAuthRetryableFetchError(refreshed.error),
        discarded: isAuthRefreshDiscardedError(refreshed.error),
      })
    : 'keep-session';
  console.warn(`[auth] token refresh failed: ${failure}`);
  if (failure === 'session-invalid') throw new SessionInvalidError();
  const { data: after } = await supabase.auth.getSession();
  lastIssuedToken = after.session?.access_token ?? null;
  return lastIssuedToken;
}

export interface ConnectorHooks {
  /** Server confirmed the device is revoked: purge local data and sign out. */
  onDeviceRevoked: () => void;
  /** Server does not know this device (registration failed earlier): register again. */
  registerDevice: () => Promise<void>;
}

/**
 * Uploads the local queue to supabase/functions/sync-ingest. A batch is completed (removed from the queue)
 * ONLY when the server answered every operation in it; every other outcome keeps the queue and retries, so
 * an acknowledged local record is never dropped by a server or network fault.
 */
/**
 * Diagnostics for the spike's fault tests: batch size and outcome only (HTTP status or error type), never
 * household data (CLAUDE.md: no personal health data in logs).
 */
function logUpload(opCount: number, outcome: string): void {
  console.warn(`[sync] upload of ${opCount} op(s): ${outcome}`);
}

export class SupabaseConnector implements PowerSyncBackendConnector {
  constructor(
    private readonly deviceId: string,
    private readonly hooks: ConnectorHooks,
  ) {}

  async fetchCredentials(): Promise<PowerSyncCredentials | null> {
    // PowerSync calls this on every (re)connect, including after a rejected token: always a fresh one.
    const token = await accessToken();
    if (!token) return null;
    // Download path: an idle revoked device must stop syncing too, not only on upload. Best effort when
    // offline; the server-side gate for real data is session revocation (report §5).
    const { data: device } = await supabase
      .schema('identity')
      .from('device_registration')
      .select('trust_status')
      .eq('id', this.deviceId)
      .maybeSingle();
    if (device?.trust_status === 'revoked') {
      this.hooks.onDeviceRevoked();
      return null;
    }
    return { endpoint: config.powersyncUrl, token };
  }

  async uploadData(db: AbstractPowerSyncDatabase): Promise<void> {
    if (Date.now() < nextUploadAt) throw new Error('sync backing off after a refused batch');
    const batch = await db.getCrudBatch(50);
    if (!batch) return;

    const ops: SyncOperation[] = [];
    const unsupported: CrudEntry[] = [];
    for (const entry of batch.crud) {
      try {
        ops.push(
          entry.table === VISIT_TABLE
            ? toVisitOperation(entry, { deviceId: this.deviceId })
            : toSyncOperation(entry, { deviceId: this.deviceId }),
        );
      } catch (e) {
        if (e instanceof UnsupportedOperationError) unsupported.push(entry);
        else throw e;
      }
    }
    for (const entry of unsupported) {
      await setStatus(db, entry.id, 'rejected', 'UNSUPPORTED_OP', null, statusTableOf(entry.table));
    }
    if (ops.length === 0) {
      await batch.complete();
      return;
    }
    const entityOf = new Map(ops.map((op) => [op.op_id, String(op.payload.id)]));
    const tableOf = (op: SyncOperation): StatusTable =>
      op.entity === 'visit' ? 'visit_sync_status' : 'household_sync_status';
    const tableById = new Map(ops.map((op) => [op.op_id, tableOf(op)]));

    const backToPending = async (reason: string | null = null) => {
      for (const op of ops) {
        await setStatus(db, String(op.payload.id), 'pending', reason, null, tableOf(op));
      }
    };

    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      await backToPending();
      throw new Error(
        (await readStoredUserId()) ? 'session not refreshed yet: offline' : 'not signed in',
      );
    }

    for (const op of ops) {
      await setStatus(db, String(op.payload.id), 'syncing', null, null, tableOf(op));
    }

    let response: Response;
    try {
      // A stalled upload is abandoned and retried; the server de-duplicates by op id and idempotency key.
      response = await uploadFetch(syncIngestUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${data.session.access_token}`,
          ...appVersionHeader('chw', Constants.expoConfig?.version),
        },
        body: JSON.stringify({ protocol: SYNC_PROTOCOL_VERSION, device_id: this.deviceId, ops }),
      });
    } catch (networkError) {
      await backToPending();
      logUpload(ops.length, networkError instanceof Error ? networkError.name : 'network error');
      throw networkError;
    }
    logUpload(ops.length, `HTTP ${response.status}`);

    const answer: unknown = await response.json().catch(() => null);
    const outcome = interpretResponse(response.status, answer);
    switch (outcome.kind) {
      case 'wipe':
        this.hooks.onDeviceRevoked();
        throw new Error('DEVICE_REVOKED');
      case 'reregister':
        backOff(); // a registration that keeps failing must not retry in a tight loop
        await backToPending();
        await this.hooks.registerDevice();
        throw new Error('DEVICE_UNKNOWN: registered again, retrying');
      case 'signin':
        // The token was expired by the server's clock; refresh so the retry does not loop on it.
        await backToPending();
        await accessToken(true).catch(() => null);
        throw new Error('sync-ingest HTTP 401');
      case 'blocked':
        backOff();
        await backToPending(response.status === 403 ? 'FORBIDDEN' : null);
        throw new Error(`sync-ingest refused the batch (HTTP ${response.status})`);
      case 'split':
      case 'retry':
        backOff();
        // Households are small: a 413 cannot come from 50 of them; keep the queue and retry later.
        await backToPending();
        throw new Error(`sync-ingest HTTP ${response.status}`);
      case 'results':
        break;
    }

    // Each sent operation takes the state of its answer; one without an answer stays pending and the batch
    // is not completed, so nothing is ever shown as received before the server said so (OFF-006).
    const states = applyResults(ops, outcome.results);
    let allAnswered = true;
    for (const [opId, { state, result }] of states) {
      const entityId = entityOf.get(opId) ?? '';
      if (state === 'pending') allAnswered = false;
      await setStatus(db, entityId, state, result?.reason_code ?? null, null, tableById.get(opId));
      const sent = ops.find((op) => op.op_id === opId);
      // A conflict keeps the CHW's values; a refused visit keeps its answers (they are not on the server and would
      // otherwise be lost). Both stay encrypted on this phone for 30 days and block sign-out until removed.
      if (state === 'conflict' || (state === 'rejected' && sent?.entity === 'visit')) {
        await db.execute(
          `INSERT INTO sync_conflict_copy (id, entity, entity_id, payload, reason_code, created_at)
           SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM sync_conflict_copy WHERE id = ?)`,
          [
            opId,
            sent?.entity ?? 'household',
            entityId,
            JSON.stringify(sent?.payload ?? {}),
            result?.reason_code ?? null,
            new Date().toISOString(),
            opId,
          ],
        );
      }
    }
    if (!allAnswered) {
      backOff();
      throw new Error('incomplete answer from sync-ingest; retrying');
    }
    failedAttempts = 0;
    nextUploadAt = 0;
    await batch.complete();
  }
}
