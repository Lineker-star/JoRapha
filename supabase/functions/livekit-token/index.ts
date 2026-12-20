// livekit-token — the only way into a teleconsultation room (playbook Step 3.2, ADR-007, migration 0031).
//
//   POST { appointmentId }  →  200 { token, url, room, channel, side, expiresAt }
//
// 1. The caller's JWT is verified, then api.consultation_join runs AS THE CALLER: it checks that they are the
//    appointment's patient, a caregiver with view_record, or its clinician (two-step sign-in, active role), that the
//    appointment is a confirmed video/audio one and that it is within its window (15 minutes before the start to 30
//    minutes after the end). It records and audits the join.
// 2. Only then is a token signed, for that room only, expiring at the latest 2 hours later. Recording is never
//    granted. Room and participant names carry no personal data (ADR-004: LiveKit Cloud is a processor).
// 3. Secrets: LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL (wss://…). Without them: 503 NOT_CONFIGURED.
//
// Never logs ids, names or tokens; only reason codes.

import { createClient } from 'npm:@supabase/supabase-js@2.119.1';
import { z } from 'npm:zod@4.6.7';

import { signToken } from './token.ts';
import { readLimited } from '../_shared/body.ts';
import { log, serveLogged } from '../_shared/log.ts';

const request = z.object({ appointmentId: z.guid() }).strict();
const joined = z.object({
  room: z.string().regex(/^jr-[0-9a-f]{32}$/),
  identity: z.string().regex(/^(patient|caregiver|clinician)-[0-9a-f]{12}$/),
  side: z.enum(['patient', 'caregiver', 'clinician']),
  channel: z.enum(['video', 'audio']),
  expires_at: z.string(),
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function refuse(status: number, error: string): Response {
  log.warn('refused', { reason: error });
  return json(status, { error });
}

Deno.serve(
  serveLogged('livekit-token', async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });

    const authorization = req.headers.get('Authorization') ?? '';
    if (!authorization.startsWith('Bearer ')) return refuse(401, 'UNAUTHENTICATED');

    const apiKey = Deno.env.get('LIVEKIT_API_KEY');
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET');
    const livekitUrl = Deno.env.get('LIVEKIT_URL');
    if (!apiKey || !apiSecret || !livekitUrl || !livekitUrl.startsWith('wss://')) {
      return refuse(503, 'NOT_CONFIGURED');
    }

    const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: userData, error: userError } = await caller.auth.getUser(authorization.slice(7));
    if (userError || !userData.user) return refuse(401, 'UNAUTHENTICATED');

    let body: unknown;
    try {
      const text = await readLimited(req, 2048);
      if (text === null) return refuse(413, 'TOO_LARGE');
      body = JSON.parse(text);
    } catch {
      return refuse(400, 'INVALID_REQUEST');
    }
    const parsed = request.safeParse(body);
    if (!parsed.success) return refuse(400, 'INVALID_REQUEST');

    const { data, error } = await caller
      .schema('api')
      .rpc('consultation_join', { p_appointment_id: parsed.data.appointmentId });
    if (error) {
      if (error.code === '42501') return refuse(403, 'NOT_ALLOWED');
      if (error.message === 'NOT_NOW' || error.message === 'WRONG_CHANNEL')
        return refuse(409, error.message);
      return refuse(503, 'RETRY_LATER');
    }
    if (data && typeof data === 'object' && 'error' in data) return refuse(403, 'NOT_ALLOWED');
    const room = joined.safeParse(data);
    if (!room.success) return refuse(503, 'RETRY_LATER');

    const now = Math.floor(Date.now() / 1000);
    const expiresAt = Math.min(
      Math.floor(Date.parse(room.data.expires_at) / 1000),
      now + 2 * 60 * 60,
    );
    if (!(expiresAt > now)) return refuse(409, 'NOT_NOW');

    const token = await signToken(
      { room: room.data.room, identity: room.data.identity, channel: room.data.channel, expiresAt },
      apiKey,
      apiSecret,
      now,
    );
    return json(200, {
      token,
      url: livekitUrl,
      room: room.data.room,
      channel: room.data.channel,
      side: room.data.side,
      expiresAt: new Date(expiresAt * 1000).toISOString(),
    });
  }),
);
