// payments-webhook — payment and refund confirmations from providers (Step 5.4, migration 0040).
//
//   POST ?provider=<code>  (body and headers in the provider's own format)
//
// 1. The provider's adapter authenticates the request (signature over timestamp and body, 5 minutes at most).
//    Anything it cannot authenticate: 401, nothing recorded (a forged webhook changes nothing).
// 2. api.payments_record_event (service role) stores each provider event once; a duplicate returns 200 without a
//    second status change, so providers that retry stop retrying. Only an event for the exact amount marks an
//    invoice paid; anything else goes to the admin reconciliation queue.
// The gateway JWT check is off for this function (config.toml): the provider has no Supabase session.
// Logs: outcome codes only, never the body.

import { createClient } from 'npm:@supabase/supabase-js@2.119.1';

import { paymentAdapter } from '../_shared/payments.ts';
import { readLimited } from '../_shared/body.ts';
import { log, serveLogged } from '../_shared/log.ts';

const MAX_BODY = 8192;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

Deno.serve(
  serveLogged('payments-webhook', async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });
    if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY)
      return json(413, { error: 'TOO_LARGE' });
    const provider = new URL(req.url).searchParams.get('provider') ?? '';
    const adapter = /^[a-z0-9_]{2,30}$/.test(provider) ? paymentAdapter(provider) : null;
    if (!adapter) return json(404, { error: 'UNKNOWN_PROVIDER' });

    // Stops reading past MAX_BODY bytes, also for a chunked body without Content-Length.
    const rawBody = await readLimited(req, MAX_BODY);
    if (rawBody === null) return json(413, { error: 'TOO_LARGE' });
    const event = await adapter.verifyWebhook(req.headers, rawBody).catch(() => null);
    if (!event) {
      log.warn('refused', { reason: 'UNAUTHENTICATED' });
      return json(401, { error: 'UNAUTHENTICATED' });
    }

    const service = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const { data, error } = await service.schema('api').rpc('payments_record_event', {
      p_provider: adapter.provider,
      p_event_id: event.eventId,
      p_kind: event.kind,
      p_provider_ref: event.providerRef,
      p_status: event.status,
      p_amount_xaf: event.amountXaf,
      p_raw_status: event.rawStatus,
      p_our_ref: event.ourRef,
    });
    if (error) {
      log.error('not_recorded', { code: error.code ?? 'unknown' });
      return json(503, { error: 'TRY_AGAIN' }); // the provider retries; the event id keeps it idempotent
    }
    log.info('recorded', { outcome: String(data) });
    return json(200, { outcome: data });
  }),
);
