import { type MessageError, messageErrorKey, type Thread, threadSchema } from '@jorapha/domain';

import { isNetworkError } from './record';
import { supabase } from './supabase';
import { withLimit } from './withLimit';

/*
 * The messages of one remote visit, in the app (migration 0031, the same database functions as the website). Online
 * only: nothing is kept on the phone, and the database decides who may read and write and until when.
 */

/**
 * After this a send is "not confirmed": the message may or may not have arrived, and may still arrive. Sending the
 * same text again is safe (same id); a changed text is a new message.
 */
export const SEND_LIMIT = 25_000;

/** The server refused to show this thread: it is not for this person, or the visit is not a remote one. */
export class ThreadRefused extends Error {
  constructor() {
    super('thread refused');
  }
}

/** The thread, or ThreadRefused; any other failure throws so that it is shown as "could not be loaded". */
export async function loadThread(appointmentId: string): Promise<Thread> {
  const { data, error } = await supabase
    .schema('api')
    .rpc('consultation_messages', { p_appointment_id: appointmentId });
  if (error) {
    if (error.code === '42501') throw new ThreadRefused();
    throw new Error('thread not loaded');
  }
  if (data && typeof data === 'object' && 'error' in data) throw new ThreadRefused();
  const parsed = threadSchema.safeParse(data);
  if (!parsed.success) throw new Error('thread not readable');
  return parsed.data;
}

/** The text being sent and the id it was first sent with. */
export interface Pending {
  id: string;
  body: string;
}

/**
 * The id to send this text with. The same text keeps its id, so a retry after a lost answer is recognised by the
 * database as the same message and never posted twice (OFF-004); a changed text is a new message with a new id.
 */
export function pendingFor(pending: Pending | null, body: string, newId: () => string): Pending {
  const text = body.trim();
  return pending && pending.body === text ? pending : { id: newId(), body: text };
}

/** True when the thread shows the message sent with this id: an unconfirmed send did arrive. */
export function arrived(thread: Thread, pending: Pending): boolean {
  const id = pending.id.toLowerCase();
  return thread.messages.some((m) => m.mine && m.id.toLowerCase() === id);
}

/** `unconfirmed`: no clear answer, so nobody can say whether the message arrived. */
export type SendAnswer =
  { done: true } | { done: false; error: Exclude<MessageError, 'tryAgain'> | 'unconfirmed' };

export async function sendMessage(appointmentId: string, pending: Pending): Promise<SendAnswer> {
  try {
    const { error } = await withLimit(
      Promise.resolve(
        supabase.schema('api').rpc('send_consultation_message', {
          p_id: pending.id,
          p_appointment_id: appointmentId,
          p_body: pending.body,
          p_attachment_name: null,
          p_with_attachment: false,
        }),
      ),
      SEND_LIMIT,
    );
    if (!error) return { done: true };
    if (isNetworkError(error)) return { done: false, error: 'unconfirmed' };
    const key = messageErrorKey(error);
    // An unknown failure says nothing about whether the message was stored.
    return { done: false, error: key === 'tryAgain' ? 'unconfirmed' : key };
  } catch {
    return { done: false, error: 'unconfirmed' };
  }
}
