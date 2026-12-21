// ai-gateway — the only path from any JoRapha app to a language model (Step 6.1, migration 0042, ADR-010).
//
//   POST { task, locale, question, symptoms?, documentId?, patientId? }  →  200 { outcome, text?, citations?, reference? }
//     task: navigate | educate | prepare_visit | explain_document
//     outcome: answer | abstain | refuse | escalate | unavailable | limited
//
// The rules and their order are in gateway.ts. ANTHROPIC_API_KEY exists only here, as an Edge Function secret; without
// it every request is "unavailable", except that danger signs still escalate.
// Logs: outcome and error class only. Never the question, the answer, an identifier or the user.

import Anthropic from 'npm:@anthropic-ai/sdk@1.17.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.1';

import { hasDangerSign } from './danger.ts';
import { ask, type Begin, type Context, type Deps, parseInput } from './gateway.ts';
import { readLimited } from '../_shared/body.ts';
import { log, serveLogged } from '../_shared/log.ts';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };

Deno.serve(
  serveLogged('ai-gateway', async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });
    const authorization = req.headers.get('Authorization') ?? '';
    if (!authorization.startsWith('Bearer ')) return json(401, { error: 'UNAUTHENTICATED' });
    const body = await readLimited(req, 8192);
    if (body === null) return json(413, { error: 'TOO_LARGE' });
    let input;
    try {
      input = parseInput(JSON.parse(body));
    } catch {
      input = null;
    }
    if (!input) return json(400, { error: 'INVALID' });

    const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
    if (!apiKey && !hasDangerSign(input.question, input.symptoms)) {
      log.info('unavailable', { reason: 'no_key' });
      return json(200, { outcome: 'unavailable' });
    }

    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      ...options,
      global: { headers: { Authorization: authorization } },
    });
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options);

    let denied = false;
    const deps: Deps = {
      now: () => performance.now(),
      async begin(i) {
        // The caller's own session: the database verifies the token, the account, the switch and the limits at once.
        const { data, error } = await caller.schema('api').rpc('ai_begin', {
          p_task: i.task,
          p_locale: i.locale,
          p_document_id: i.documentId,
          p_patient_id: i.patientId,
        });
        if (error) {
          denied =
            error.message === 'NOT_ALLOWED' || error.code === 'PGRST301' || error.code === '42501';
          log.error('begin_failed', { code: error.code ?? 'unknown' });
          return { status: 'off' };
        }
        return data as Begin;
      },
      async context(i, userId) {
        // The question stays in our own database here; it is compared with approved content and not stored.
        const { data, error } = await service.schema('api').rpc('ai_context', {
          p_task: i.task,
          p_locale: i.locale,
          p_question: i.question,
          p_user_id: userId,
          p_document_id: i.documentId,
        });
        if (error) throw new Error('CONTEXT');
        return data as Context;
      },
      async finish(f) {
        const { data, error } = await service.schema('api').rpc('ai_finish', {
          p_call_id: f.callId,
          p_outcome: f.outcome,
          p_decided_by: f.decidedBy,
          p_policy_version: f.policyVersion,
          p_model: f.model,
          p_content_ids: f.contentIds,
          p_latency_ms: f.latencyMs,
        });
        if (error) {
          log.error('not_recorded', { code: error.code ?? 'unknown' });
          return false;
        }
        return data === true;
      },
      async logEscalation(i, latencyMs) {
        const { data, error } = await caller.schema('api').rpc('ai_log_escalation', {
          p_task: i.task,
          p_locale: i.locale,
          p_latency_ms: latencyMs,
        });
        return error ? null : (data as string);
      },
      async model(request) {
        const client = new Anthropic({ apiKey, timeout: 30_000, maxRetries: 1, logLevel: 'off' });
        try {
          const m = await client.messages.create(request);
          const text = m.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
          return { model: m.model, stopReason: m.stop_reason, text };
        } catch (e) {
          // The class of the error only: a message could repeat the request.
          log.error('provider_error', {
            status: e instanceof Anthropic.APIError ? String(e.status ?? 'connection') : 'unknown',
          });
          throw new Error('MODEL');
        }
      },
    };

    const result = await ask(input, deps);
    if (denied) return json(401, { error: 'UNAUTHENTICATED' });
    log.info('answered', { outcome: result.outcome });
    return json(200, result);
  }),
);
