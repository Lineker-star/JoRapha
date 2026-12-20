import type { Slot } from '@jorapha/domain';
import {
  appVersionHeader,
  interpretResponse,
  nextRetryDelayMs,
  SYNC_PROTOCOL_VERSION,
} from '@jorapha/sync';
import Constants from 'expo-constants';

import * as Crypto from 'expo-crypto';

import { config } from '../config';
import { getDeviceId, registerDevice } from './device';
import {
  addItem,
  afterAnswers,
  type OutboxItem,
  parseOutbox,
  queuedRequest,
  withoutListed,
} from './outbox';
import { secureStorage } from './secureStorage';
import { supabase } from './supabase';
import { withLimit } from './withLimit';

/*
 * The kept booking requests of one account (outbox.ts), in the phone's keystore, and their sending through
 * sync-ingest. All changes run one after the other, so a send never overwrites a request added meanwhile.
 */

const keyOf = (userId: string) => `jorapha.outbox.${userId}`;
/** A send that gets no answer in this time is given up and tried again later; the server de-duplicates. */
export const SEND_LIMIT = 25_000;

let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

const listeners = new Set<() => void>();
/** Called after every change, so the visits list reads the kept requests (and the server) again. */
export function onOutboxChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const changed = () => listeners.forEach((l) => l());

const read = async (userId: string) => parseOutbox(await secureStorage.getItem(keyOf(userId)));

async function write(userId: string, items: OutboxItem[]): Promise<void> {
  if (items.length === 0) await secureStorage.removeItem(keyOf(userId));
  else await secureStorage.setItem(keyOf(userId), JSON.stringify(items));
}

export function loadOutbox(userId: string): Promise<OutboxItem[]> {
  return enqueue(() => read(userId));
}

/** Changes the kept requests of one account in one step. */
export function updateOutbox(
  userId: string,
  change: (items: OutboxItem[]) => OutboxItem[],
): Promise<OutboxItem[]> {
  return enqueue(async () => {
    const next = change(await read(userId));
    await write(userId, next);
    changed();
    return next;
  });
}

/**
 * Keeps a request whose answer was lost, with the ids it was sent with, to be sent again by itself. False when it
 * could not be kept (the person is told to send it again themselves).
 */
export async function keepRequest(
  userId: string,
  input: {
    slot: Slot;
    patientId: string;
    ids: { appointment: string; key: string };
    forWho: string | null;
  },
): Promise<boolean> {
  try {
    const deviceId = await getDeviceId(userId);
    const item = queuedRequest({
      ...input,
      deviceId,
      now: new Date(),
      uuid: () => Crypto.randomUUID(),
    });
    return await enqueue(async () => {
      // Signed out meanwhile (the list was erased), or another account is in: nothing is kept.
      const { data } = await supabase.auth.getSession();
      if (closed.has(userId) || data.session?.user.id !== userId) return false;
      await write(userId, addItem(await read(userId), item));
      changed();
      return true;
    });
  } catch {
    return false;
  }
}

/** Removes a refused request at the person's wish. A waiting one is never removed here: it may have arrived. */
export function dismissRefused(userId: string, appointmentId: string): Promise<OutboxItem[]> {
  return updateOutbox(userId, (items) =>
    items.filter((i) => i.state !== 'rejected' || String(i.op.payload.id) !== appointmentId),
  );
}

/** The visits list from the server shows these: they were received. */
export function forgetListed(userId: string, appointmentIds: readonly string[]): Promise<void> {
  return enqueue(async () => {
    const items = await read(userId);
    const next = withoutListed(items, appointmentIds);
    if (next.length !== items.length) {
      await write(userId, next);
      changed();
    }
  });
}

/** Personal data: erased with the rest at sign-out. */
export function eraseOutbox(userId: string): Promise<void> {
  closed.add(userId);
  return enqueue(() => secureStorage.removeItem(keyOf(userId)));
}

/**
 * Accounts whose kept requests were erased at sign-out. A request whose answer arrives after that is not kept: its
 * data must not outlive the sign-out. Opened again when the account is in use again (openOutbox).
 */
const closed = new Set<string>();

/** The account is signed in and unlocked: requests may be kept for it again. */
export function openOutbox(userId: string): void {
  closed.delete(userId);
}

let sending = false;
let attempts = 0;
let notBefore = 0;

/**
 * Sends the waiting requests of this account once. Never drops a request on a network or server fault: only the
 * server's answer per request takes it out (OFF-006). Returns quietly when there is nothing to do or it is too soon.
 */
export async function sendOutbox(userId: string, now = Date.now()): Promise<void> {
  if (sending || now < notBefore) return;
  sending = true;
  try {
    const waiting = (await loadOutbox(userId)).filter((i) => i.state === 'waiting');
    if (waiting.length === 0) {
      attempts = 0;
      return;
    }
    const { data } = await supabase.auth.getSession();
    // Another account, or none: these requests are not theirs to send.
    if (!data.session || data.session.user.id !== userId) return;
    // Sent under this phone's current id for the account: retries are matched by op id, not by device.
    const deviceId = await getDeviceId(userId);
    const ops = waiting.map((i) => ({ ...i.op, device_id: deviceId }));
    const backOff = () => {
      notBefore = Date.now() + nextRetryDelayMs(attempts++);
    };
    let response: Response;
    try {
      response = await withLimit(
        fetch(`${config.supabaseUrl}/functions/v1/sync-ingest`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            Authorization: `Bearer ${data.session.access_token}`,
            ...appVersionHeader('patient', Constants.expoConfig?.version),
          },
          body: JSON.stringify({
            protocol: SYNC_PROTOCOL_VERSION,
            device_id: deviceId,
            ops,
          }),
        }),
        SEND_LIMIT,
      );
    } catch {
      backOff();
      return;
    }
    const answer: unknown = await response.json().catch(() => null);
    const outcome = interpretResponse(response.status, answer);
    if (outcome.kind === 'reregister') {
      backOff();
      await registerDevice(userId).catch(() => undefined);
      return;
    }
    if (outcome.kind === 'signin') {
      backOff();
      await supabase.auth.refreshSession().catch(() => undefined);
      return;
    }
    if (outcome.kind === 'wipe' || (outcome.kind === 'blocked' && response.status === 403)) {
      // This phone was revoked, or the account may not send from it: the server will never take these requests from
      // it. Said so, never left waiting.
      // Local codes: the server never looked at these requests (KeptRequests says "not sent from this phone").
      const reason = outcome.kind === 'wipe' ? 'LOCAL_DEVICE_REVOKED' : 'LOCAL_NOT_ALLOWED';
      await updateOutbox(userId, (items) =>
        items.map((i) =>
          i.state === 'waiting' ? { ...i, state: 'rejected' as const, reason } : i,
        ),
      );
      return;
    }
    if (outcome.kind !== 'results') {
      // Revoked, refused or server trouble: kept, still "not confirmed", tried again later.
      backOff();
      return;
    }
    const results = outcome.results;
    let unanswered = false;
    await updateOutbox(userId, (items) => {
      const next = afterAnswers(items, ops, results);
      unanswered = next.items.some(
        (i) => i.state === 'waiting' && ops.some((op) => op.op_id === i.op.op_id),
      );
      return next.items;
    });
    if (unanswered) backOff();
    else {
      attempts = 0;
      notBefore = 0;
    }
  } finally {
    sending = false;
  }
}

/** Starts again from scratch for another account. */
export function resetSending(): void {
  attempts = 0;
  notBefore = 0;
}
