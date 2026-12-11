'use server';

import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

import {
  type CallError,
  callErrorKey,
  type CallToken,
  callTokenSchema,
  MESSAGE_MAX,
  type MessageError,
  messageErrorKey,
} from './rules';

/*
 * Every action runs with the caller's own session. The database (migration 0031) and the livekit-token Edge Function
 * decide who may join or write; nothing here trusts the browser.
 */

const TOKEN_FUNCTION = 'livekit-token';
const id = z.guid();

/** A room token for this appointment, or the reason it is refused. */
export async function getCallToken(
  appointmentId: string,
): Promise<{ token: CallToken } | { error: CallError }> {
  if (!id.safeParse(appointmentId).success) return { error: 'notAllowed' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.functions.invoke(TOKEN_FUNCTION, {
    body: { appointmentId },
  });
  if (error) {
    const response: unknown = (error as { context?: unknown }).context;
    if (!(response instanceof Response)) return { error: 'tryAgain' };
    const answer: unknown = await response.json().catch(() => null);
    const code = z.object({ error: z.string() }).safeParse(answer);
    return { error: callErrorKey(code.success ? code.data.error : undefined) };
  }
  const parsed = callTokenSchema.safeParse(data);
  return parsed.success ? { token: parsed.data } : { error: 'tryAgain' };
}

export interface MessageState {
  error?: MessageError;
  done?: boolean;
}

const sendSchema = z.object({
  messageId: id,
  appointmentId: id,
  body: z.string().max(MESSAGE_MAX),
  attachmentName: z.string().max(200).optional(),
  withAttachment: z.boolean(),
});

/**
 * Send a message. The id comes from the browser and is reused on a retry, so a lost answer never sends twice
 * (OFF-004). An attachment must already be in Storage under <appointment>/<message>.<ext>.
 */
export async function sendMessage(input: z.input<typeof sendSchema>): Promise<MessageState> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid' };
  const { messageId, appointmentId, body, attachmentName, withAttachment } = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('send_consultation_message', {
    p_id: messageId,
    p_appointment_id: appointmentId,
    p_body: body,
    p_attachment_name: attachmentName ?? null,
    p_with_attachment: withAttachment,
  });
  return error ? { error: messageErrorKey(error) } : { done: true };
}

/** A one-minute link to an attachment; Storage policies allow only the appointment's participants. */
export async function attachmentLink(
  path: string,
): Promise<{ url: string } | { error: 'notAllowed' }> {
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png)$/.test(path)) return { error: 'notAllowed' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.storage
    .from('consultation-attachments')
    .createSignedUrl(path, 60);
  return error || !data ? { error: 'notAllowed' } : { url: data.signedUrl };
}
