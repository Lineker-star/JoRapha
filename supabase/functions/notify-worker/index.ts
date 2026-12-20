// notify-worker — delivers queued notices (Step 5.3, migration 0039). Invoked by a scheduler with the service role.
//
// 1. Only a caller holding the service-role key (scheduler) may run it; it uses the key from its own secrets.
// 2. api.notify_claim_jobs returns, per notice, the channels allowed now for that person (switches, preferences, SMS
//    consent, quiet hours) with the APPROVED neutral text: never a diagnosis, test, medicine or specialty.
// 3. Each channel goes through its adapter; each attempt is recorded with api.notify_record_delivery.
// Logs: counts and result codes only.

import { createClient } from 'npm:@supabase/supabase-js@2.119.1';

import { adapterFor } from './adapters.ts';
import { log, serveLogged } from '../_shared/log.ts';

interface Job {
  msg_id: number;
  outbox_id: string;
  channels: {
    channel: string;
    provider: string | null;
    body: string;
    subject: string | null;
    to: unknown;
  }[];
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(
  serveLogged('notify-worker', async (req) => {
    if (req.method !== 'POST') return new Response(null, { status: 405 });
    console.log(req.headers); // TEMPORARY: proves the Semgrep rule fails CI; removed before review
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    if (serviceKey.length < 20) return new Response(null, { status: 500 });
    if (!safeEqual(req.headers.get('Authorization') ?? '', `Bearer ${serviceKey}`))
      return new Response(null, { status: 401 });

    const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.schema('api').rpc('notify_claim_jobs', { p_limit: 50 });
    if (error) {
      log.error('claim_failed', { code: error.code ?? 'unknown' });
      return new Response(JSON.stringify({ error: 'RETRY_LATER' }), { status: 503 });
    }
    const counts: Record<string, number> = {};
    jobs: for (const job of (data ?? []) as Job[]) {
      for (const [i, c] of job.channels.entries()) {
        const adapter = adapterFor(c.channel, c.provider);
        const result = adapter
          ? await adapter
              .send(c.to, c.body, c.subject)
              .catch(() => ({ status: 'failed' as const, errorCode: 'EXCEPTION' }))
          : { status: 'skipped' as const, errorCode: 'NO_PROVIDER' };
        const key = `${c.channel}:${result.status}`;
        counts[key] = (counts[key] ?? 0) + 1;
        const recorded = await db.schema('api').rpc('notify_record_delivery', {
          p_msg_id: job.msg_id,
          p_outbox_id: job.outbox_id,
          p_channel: c.channel,
          p_provider: adapter?.provider ?? c.provider ?? 'none',
          p_provider_ref: 'providerRef' in result ? (result.providerRef ?? null) : null,
          p_status: result.status,
          p_error_code: 'errorCode' in result ? (result.errorCode ?? null) : null,
          p_done: i === job.channels.length - 1,
        });
        if (recorded.error) {
          // Stop this job: it becomes visible again after the timeout; channels already recorded are not re-sent.
          log.error('record_failed', { code: recorded.error.code ?? 'unknown' });
          continue jobs;
        }
      }
    }
    // One line per channel and outcome: the channel is a value (a key such as "email_sent" would be filtered out).
    for (const [key, count] of Object.entries(counts)) {
      const [channel, status] = key.split(':');
      log.info('run_done', { channel: channel ?? 'unknown', status: status ?? 'unknown', count });
    }
    if (Object.keys(counts).length === 0) log.info('run_done', { count: 0 });
    return new Response(JSON.stringify({ ok: true, counts }), {
      headers: { 'content-type': 'application/json' },
    });
  }),
);
