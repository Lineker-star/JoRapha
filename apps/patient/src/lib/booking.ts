import {
  bookingResult,
  isRetryable,
  parseHelped,
  parseSlots,
  refusalKey,
  type SchedulingError,
  schedulingErrorKey,
  type Slot,
} from '@jorapha/domain';
import * as Crypto from 'expo-crypto';

import { someHidden } from './appointments';
import { supabase } from './supabase';
import { withLimit } from './withLimit';

/*
 * Booking from the phone, online only. The database decides everything (who may book for whom, the hold, the price,
 * the limits); nothing here is shown as booked before it has answered, and a request is never shown as confirmed.
 */

/** find_slots answers at most this many times (0028). */
export const SLOT_LIMIT = 200;
export const DAYS_AHEAD = 14;
/** After this, for the whole action: "no answer" is more honest than waiting on. Sending again is safe. */
export const ANSWER_LIMIT = 25_000;

export interface Person {
  patientId: string;
  /** null: the signed-in person. */
  name: string | null;
  isSelf: boolean;
}

export interface People {
  people: Person[];
  /** Somebody this person may book for is not named by the server, so they cannot be chosen here. */
  hidden: boolean;
}

/** `unconfirmed`: no answer arrived, so nobody can say whether the request was received. */
export type Answer = { done: true } | { done: false; error: SchedulingError | 'unconfirmed' };

/** From today by the server's clock, not the phone's. Throws when it could not be read: that must never look like "no free time". */
export async function loadFreeTimes(): Promise<Slot[]> {
  const { data, error } = await supabase.schema('api').rpc('find_slots', {
    p_days: DAYS_AHEAD,
  });
  if (error) throw error;
  return parseSlots(data);
}

/** The times a confirmed visit can move to: the same clinician and facility. */
export async function loadMoveTimes(appointmentId: string): Promise<Slot[]> {
  const { data, error } = await supabase
    .schema('api')
    .rpc('reschedule_slots', { p_appointment_id: appointmentId });
  if (error) throw error;
  return parseSlots(data);
}

/** The people this person may book for. The database checks each request again. */
export async function loadPeople(userId: string): Promise<People> {
  const person = await supabase
    .schema('identity')
    .from('person')
    .select('id')
    .eq('user_account_id', userId)
    .maybeSingle();
  if (person.error) throw person.error;
  const people: Person[] = [];
  if (person.data) {
    const own = await supabase
      .schema('patient')
      .from('patient')
      .select('id')
      .eq('person_id', (person.data as { id: string }).id)
      .eq('status', 'active')
      .maybeSingle();
    if (own.error) throw own.error;
    if (own.data)
      people.push({ patientId: (own.data as { id: string }).id, name: null, isSelf: true });
  }
  const links = await supabase.schema('api').rpc('my_care_links');
  if (links.error) throw links.error;
  const helped = parseHelped(links.data);
  for (const l of helped)
    if (
      l.effective &&
      l.patient_id !== null &&
      l.scopes.includes('book_appointments') &&
      !people.some((p) => p.patientId === l.patient_id)
    )
      people.push({ patientId: l.patient_id, name: l.name, isSelf: false });
  return { people, hidden: someHidden(helped) };
}

/**
 * Who a request is for, once a time is chosen (wrong-patient risk). Alone on the list: that person. With several,
 * nobody: the person must pick. A choice already made is never replaced, also when the list has changed since.
 */
export const firstChoice = (people: readonly Person[], current: string | null): string | null =>
  current ?? (people.length === 1 ? (people[0]?.patientId ?? null) : null);

interface Ids {
  appointment: string;
  key: string;
}

/**
 * The ids of a request, kept while it has no final answer: the same request sent again is recognised by the database
 * and never books twice (OFF-004). Another time, person or visit is another request, with other ids.
 */
export function createRequestIds(newId: () => string = () => Crypto.randomUUID()) {
  const open = new Map<string, Ids>();
  return {
    of(what: string): Ids {
      const ids = open.get(what) ?? { appointment: newId(), key: newId() };
      open.set(what, ids);
      return ids;
    },
    /** A final answer, yes or no: asking again is a new request. */
    settle(what: string, answer: Answer): void {
      if (answer.done || (answer.error !== 'unconfirmed' && !isRetryable(answer.error)))
        open.delete(what);
    },
  };
}

type RpcError = { code?: string; message?: string };

/** supabase-js reports a lost connection as an error without a database code. */
const failed = (error: RpcError): Answer => {
  const key = schedulingErrorKey(error);
  return { done: false, error: key === 'tryAgain' && !error.code ? 'unconfirmed' : key };
};

function answerOf(data: unknown, error: RpcError | null): Answer {
  if (error) return failed(error);
  const result = bookingResult.safeParse(data);
  if (!result.success) return { done: false, error: 'unconfirmed' };
  return result.data.outcome === 'created'
    ? { done: true }
    : { done: false, error: refusalKey(result.data.code ?? '') };
}

/** A query of supabase-js starts only when it is awaited. */
const answerWithin = <T>(query: PromiseLike<T>): Promise<T> =>
  withLimit(Promise.resolve(query), ANSWER_LIMIT);

/** Asks for a free time. The price sent is the one shown: if it changed, the database refuses. */
export async function requestVisit(slot: Slot, patientId: string, ids: Ids): Promise<Answer> {
  try {
    const { data, error } = await answerWithin(
      supabase.schema('api').rpc('request_appointment', {
        p_appointment_id: ids.appointment,
        p_idempotency_key: ids.key,
        p_slot_id: slot.slot_id,
        p_patient_id: patientId,
        p_accepted_price_xaf: slot.price_xaf,
      }),
    );
    return answerOf(data, error);
  } catch {
    return { done: false, error: 'unconfirmed' };
  }
}

/** Asks for another time. The visit stays valid until the clinician has confirmed the new one. */
export async function requestMove(slot: Slot, appointmentId: string, ids: Ids): Promise<Answer> {
  try {
    const { data, error } = await answerWithin(
      supabase.schema('api').rpc('reschedule_appointment', {
        p_replaced_appointment_id: appointmentId,
        p_appointment_id: ids.appointment,
        p_idempotency_key: ids.key,
        p_slot_id: slot.slot_id,
        p_accepted_price_xaf: slot.price_xaf,
      }),
    );
    return answerOf(data, error);
  } catch {
    return { done: false, error: 'unconfirmed' };
  }
}

/** Safe to repeat: cancelling a cancelled visit changes nothing. */
export async function cancelVisit(appointmentId: string): Promise<Answer> {
  try {
    const { error } = await answerWithin(
      supabase.schema('api').rpc('cancel_appointment', { p_appointment_id: appointmentId }),
    );
    return error ? failed(error) : { done: true };
  } catch {
    return { done: false, error: 'unconfirmed' };
  }
}
