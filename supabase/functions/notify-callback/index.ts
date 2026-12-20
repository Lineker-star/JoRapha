// notify-callback — delivery status callbacks from notification providers (Step 5.3, migration 0039).
//
// HMAC-SHA256 with NOTIFY_CALLBACK_SECRET over `<timestamp>.<body>` (headers x-jorapha-timestamp, unix seconds, and
// x-jorapha-signature, hex). A missing or short (under 32 characters) secret, a missing or wrong signature, or a
// timestamp more than 5 minutes off: 401, nothing recorded. Delivered and failed are final in the database, so a
// replay cannot change them. The status is stored idempotently per delivery and status.
// Each provider adapter maps its own callback format to { provider, provider_ref, status } here.

import { createClient } from 'npm:@supabase/supabase-js@2.119.1';
import { z } from 'npm:zod@4.6.7';
import { readLimited } from '../_shared/body.ts';
import { log, serveLogged } from '../_shared/log.ts';
import { verifySigned } from '../_shared/signature.ts';

const body = z
  .object({
    provider: z.string().min(1).max(40),
    provider_ref: z.string().min(1).max(200),
    status: z.enum(['sent', 'delivered', 'failed']),
    raw_status: z.string().max(60).optional(),
  })
  .strict();

Deno.serve(
  serveLogged('notify-callback', async (req) => {
    if (req.method !== 'POST') return new Response(null, { status: 405 });
    const secret = Deno.env.get('NOTIFY_CALLBACK_SECRET');
    // Under 32 characters the HMAC key is too weak to trust (same rule as the payment webhooks): refuse everything.
    if (!secret || secret.length < 32) return new Response(null, { status: 401 });
    if (Number(req.headers.get('content-length') ?? '0') > 4096)
      return new Response(null, { status: 413 });
    // Stops reading past 4 KB, also for a chunked body without Content-Length.
    const text = await readLimited(req, 4096);
    if (text === null) return new Response(null, { status: 413 });
    if (!(await verifySigned(secret, req.headers, text))) {
      log.warn('bad_signature');
      return new Response(null, { status: 401 });
    }
    let parsed;
    try {
      parsed = body.safeParse(JSON.parse(text));
    } catch {
      return new Response(null, { status: 400 });
    }
    if (!parsed.success) return new Response(null, { status: 400 });
    const db = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const { data, error } = await db.schema('api').rpc('notify_record_callback', {
      p_provider: parsed.data.provider,
      p_provider_ref: parsed.data.provider_ref,
      p_status: parsed.data.status,
      p_raw: parsed.data.raw_status ?? parsed.data.status,
    });
    if (error) return new Response(null, { status: 503 });
    return new Response(JSON.stringify({ recorded: data === true }), {
      headers: { 'content-type': 'application/json' },
    });
  }),
);
