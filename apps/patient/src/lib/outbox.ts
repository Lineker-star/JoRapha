import type { Slot } from '@jorapha/domain';
import { applyResults, createOperation, type SyncOperation, type SyncResult } from '@jorapha/sync';

/*
 * Booking requests kept on the phone after a lost answer (Step 3.1, decision 10). A request that got no answer may or
 * may not have arrived, so it is kept with the SAME appointment id and idempotency key and sent again through
 * sync-ingest (migration 0032) while the app is open and unlocked: the database answers a repeat with its first
 * answer, so a request is never made twice (OFF-004).
 * - It is shown as "not confirmed as received" until the server answers; never as booked (OFF-006, RULE-03).
 * - Nothing is ever cancelled on the phone: what may have been received is only dropped when the server answered, or
 *   when the visits list shows it.
 * - Personal data: kept in the phone's keystore for one account, and erased at sign-out.
 */

/** More than this waiting at once is refused: the database allows 3 unanswered requests per person anyway. */
export const OUTBOX_MAX = 10;

/** What the person saw when they asked, so the list can say what is waiting (with the price's source and date). */
export type SlotSummary = Pick<
  Slot,
  | 'slot_id'
  | 'starts_at'
  | 'ends_at'
  | 'channel'
  | 'practitioner_name'
  | 'organization_name'
  | 'location_name'
  | 'price_xaf'
  | 'price_source'
  | 'price_updated_at'
>;

export interface OutboxItem {
  op: SyncOperation;
  slot: SlotSummary;
  /** Whom it is for, in words, as shown when asking; null: the signed-in person. */
  forWho: string | null;
  savedAt: string;
  /** waiting: no answer yet. rejected: the server refused it (reason: a sync reason code). */
  state: 'waiting' | 'rejected';
  reason: string | null;
}

export const appointmentIdOf = (item: OutboxItem): string => String(item.op.payload.id);

/** A request after a lost answer, with the ids it was first sent with. */
export function queuedRequest(input: {
  deviceId: string;
  slot: Slot;
  patientId: string;
  ids: { appointment: string; key: string };
  forWho: string | null;
  now: Date;
  uuid: () => string;
}): OutboxItem {
  const { slot } = input;
  return {
    op: createOperation({
      deviceId: input.deviceId,
      localSeq: input.now.getTime(),
      entity: 'appointment_request',
      action: 'request',
      payload: {
        id: input.ids.appointment,
        idempotency_key: input.ids.key,
        slot_id: slot.slot_id,
        patient_id: input.patientId,
        accepted_price_xaf: slot.price_xaf,
      },
      now: input.now,
      uuid: input.uuid,
    }),
    slot: {
      slot_id: slot.slot_id,
      starts_at: slot.starts_at,
      ends_at: slot.ends_at,
      channel: slot.channel,
      practitioner_name: slot.practitioner_name,
      organization_name: slot.organization_name,
      location_name: slot.location_name,
      price_xaf: slot.price_xaf,
      price_source: slot.price_source,
      price_updated_at: slot.price_updated_at,
    },
    forWho: input.forWho,
    savedAt: input.now.toISOString(),
    state: 'waiting',
    reason: null,
  };
}

/** Adds a request unless the same one (same appointment id) is already kept. */
export function addItem(items: readonly OutboxItem[], item: OutboxItem): OutboxItem[] {
  const id = appointmentIdOf(item).toLowerCase();
  if (items.some((i) => appointmentIdOf(i).toLowerCase() === id)) return [...items];
  if (items.length >= OUTBOX_MAX) throw new Error('too many requests kept on this phone');
  return [...items, item];
}

/**
 * The list after the server's answers. Received requests leave (the visits list shows them from now on); refused ones
 * stay, said to be refused, until the person removes them; one without an answer stays waiting.
 */
export function afterAnswers(
  items: readonly OutboxItem[],
  sent: readonly SyncOperation[],
  results: readonly SyncResult[],
): { items: OutboxItem[]; received: number } {
  const states = applyResults(sent, results);
  let received = 0;
  const next: OutboxItem[] = [];
  for (const item of items) {
    const answer = states.get(item.op.op_id);
    if (!answer || answer.state === 'pending') next.push(item);
    else if (answer.state === 'synced') received++;
    else
      next.push({
        ...item,
        state: 'rejected',
        reason: answer.result?.reason_code ?? 'NOT_ACCEPTED',
      });
  }
  return { items: next, received };
}

/** Drops the requests that the server's visits list already shows: they were received. */
export function withoutListed(
  items: readonly OutboxItem[],
  listedIds: readonly string[],
): OutboxItem[] {
  const listed = new Set(listedIds.map((id) => id.toLowerCase()));
  return items.filter((i) => !listed.has(appointmentIdOf(i).toLowerCase()));
}

const isString = (v: unknown): v is string => typeof v === 'string';
const isNullableString = (v: unknown): v is string | null => v === null || typeof v === 'string';

function isItem(v: unknown): v is OutboxItem {
  if (!v || typeof v !== 'object') return false;
  const i = v as Partial<OutboxItem>;
  const op = i.op as Partial<SyncOperation> | undefined;
  const slot = i.slot as Partial<SlotSummary> | undefined;
  return (
    !!op &&
    isString(op.op_id) &&
    isString(op.device_id) &&
    isString(op.idempotency_key) &&
    op.entity === 'appointment_request' &&
    op.action === 'request' &&
    !!op.payload &&
    isString(op.payload.id) &&
    !!slot &&
    isString(slot.starts_at) &&
    isString(slot.organization_name) &&
    isNullableString(i.forWho ?? null) &&
    isString(i.savedAt) &&
    (i.state === 'waiting' || i.state === 'rejected')
  );
}

/** Reads what was stored; anything unreadable is left out rather than shown wrong. */
export function parseOutbox(json: string | null): OutboxItem[] {
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter(isItem) : [];
  } catch {
    return [];
  }
}
