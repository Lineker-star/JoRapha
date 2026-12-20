// payments-initiate — the only way a payment or a refund reaches a provider (Step 5.4, migration 0040).
//
//   POST { kind: 'payment', intentId, idempotencyKey, quoteId, phone }  →  200 { intentId, invoiceId, status }
//   POST { kind: 'refund', refundId }                                     →  200 { refundId, status }
//
// 1. The caller's JWT is verified; api.start_payment / api.refund_for_submission run AS THE CALLER, so the database
//    checks who may pay (the patient or a caregiver who books for them) or refund (facility admin with two-step
//    sign-in). The service role then claims the row (one claim only), so a retry or a
//    double click is never sent twice. If the provider's answer is lost, the state stays "waiting", never "failed".
// 2. The provider's secret key exists only inside the adapter (Edge Function secrets). The client never sends or
//    receives it, and never sets a payment status: "succeeded" comes only from the provider's signed webhook.
// 3. The phone number goes to the provider only; the database keeps its last 3 digits.
// Logs: result codes only.

import { createClient } from 'npm:@supabase/supabase-js@2.119.1';
import { z } from 'npm:zod@4.6.7';

import { paymentAdapter } from '../_shared/payments.ts';
import { readLimited } from '../_shared/body.ts';
import { log, serveLogged } from '../_shared/log.ts';

const request = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('payment'),
      intentId: z.guid(),
      idempotencyKey: z.guid(),
      quoteId: z.guid(),
      phone: z.string().regex(/^\+2376\d{8}$/),
    })
    .strict(),
  z.object({ kind: z.literal('refund'), refundId: z.guid() }).strict(),
]);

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

/** Database errors the caller may see (raised by the 0040 functions); anything else is generic. */
const KNOWN = new Set([
  'NOT_ALLOWED',
  'NOTHING_TO_PAY',
  'NOT_PAYABLE',
  'ALREADY_PAID',
  'QUOTE_EXPIRED',
  'PAYMENT_IN_PROGRESS',
  'INVALID',
  'PAYMENTS_OFF',
]);

Deno.serve(
  serveLogged('payments-initiate', async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });
    const authorization = req.headers.get('Authorization') ?? '';
    if (!authorization.startsWith('Bearer ')) return refuse(401, 'UNAUTHENTICATED');
    const text = await readLimited(req, 2048);
    if (text === null) return refuse(413, 'TOO_LARGE');

    let parsed;
    try {
      parsed = request.safeParse(JSON.parse(text));
    } catch {
      return refuse(400, 'INVALID');
    }
    if (!parsed.success) return refuse(400, 'INVALID');
    const input = parsed.data;

    const url = Deno.env.get('SUPABASE_URL')!;
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: userData, error: userError } = await caller.auth.getUser(authorization.slice(7));
    if (userError || !userData.user) return refuse(401, 'UNAUTHENTICATED');
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (input.kind === 'payment') {
      const started = await caller.schema('api').rpc('start_payment', {
        p_intent_id: input.intentId,
        p_idempotency_key: input.idempotencyKey,
        p_quote_id: input.quoteId,
        p_phone_hint: input.phone.slice(-3),
      });
      if (started.error) {
        const code = KNOWN.has(started.error.message) ? started.error.message : 'TRY_AGAIN';
        return refuse(code === 'NOT_ALLOWED' ? 403 : code === 'TRY_AGAIN' ? 503 : 409, code);
      }
      const intent = started.data as {
        intent_id: string;
        invoice_id: string;
        provider: string;
        amount_xaf: number;
        status: string;
      };
      const claimed =
        intent.status === 'created'
          ? await service
              .schema('api')
              .rpc('payments_claim_intent', { p_intent_id: intent.intent_id })
          : null;
      if (claimed?.error) return refuse(503, 'TRY_AGAIN');
      // Already sent or being sent (a retry): report the status, never send again.
      if (claimed?.data !== true) {
        return json(200, {
          intentId: intent.intent_id,
          invoiceId: intent.invoice_id,
          status: intent.status === 'created' ? 'pending' : intent.status,
        });
      }
      const adapter = paymentAdapter(intent.provider);
      const result = adapter
        ? await adapter
            .initiate({
              intentId: intent.intent_id,
              amountXaf: intent.amount_xaf,
              phone: input.phone,
            })
            .catch(() => null)
        : { accepted: false, errorCode: 'NO_PROVIDER' };
      if (!result || (result.accepted && !result.providerRef)) {
        // No clear answer: the provider may have the payment. Its webhook or the reconciliation settles it.
        log.error('payment_answer_unknown');
        return json(200, {
          intentId: intent.intent_id,
          invoiceId: intent.invoice_id,
          status: 'pending',
        });
      }
      const submitted = await service.schema('api').rpc('payments_intent_submitted', {
        p_intent_id: intent.intent_id,
        p_provider_ref: result.providerRef ?? null,
        p_accepted: result.accepted,
        p_error_code: result.errorCode ?? null,
      });
      if (submitted.error) {
        log.error('submit_not_recorded', { code: submitted.error.code ?? 'unknown' });
        return json(200, {
          intentId: intent.intent_id,
          invoiceId: intent.invoice_id,
          status: 'pending',
        });
      }
      log.info('payment_submitted', {
        outcome: result.accepted ? 'pending' : 'failed',
        code: result.accepted ? null : String(result.errorCode),
      });
      return json(200, {
        intentId: intent.intent_id,
        invoiceId: intent.invoice_id,
        status: result.accepted ? 'pending' : 'failed',
      });
    }

    const pending = await caller
      .schema('api')
      .rpc('refund_for_submission', { p_refund_id: input.refundId });
    if (pending.error) {
      const code = KNOWN.has(pending.error.message) ? pending.error.message : 'TRY_AGAIN';
      return refuse(code === 'NOT_ALLOWED' ? 403 : code === 'TRY_AGAIN' ? 503 : 409, code);
    }
    const claim = await service
      .schema('api')
      .rpc('payments_claim_refund', { p_refund_id: input.refundId });
    if (claim.error) return refuse(503, 'TRY_AGAIN');
    // Already sent or being sent: report the status, never send again.
    if (!claim.data) return json(200, { refundId: input.refundId, status: pending.data });
    const refund = claim.data as {
      refund_id: string;
      provider: string;
      amount_xaf: number;
      payment_ref: string;
    };
    const adapter = paymentAdapter(refund.provider);
    const result = adapter
      ? await adapter
          .refund({
            refundId: refund.refund_id,
            paymentRef: refund.payment_ref,
            amountXaf: refund.amount_xaf,
          })
          .catch(() => null)
      : { accepted: false, errorCode: 'NO_PROVIDER' };
    if (!result || (result.accepted && !result.providerRef)) {
      log.error('refund_answer_unknown');
      return json(200, { refundId: refund.refund_id, status: 'pending' });
    }
    const submitted = await service.schema('api').rpc('payments_refund_submitted', {
      p_refund_id: refund.refund_id,
      p_provider_ref: result.providerRef ?? null,
      p_accepted: result.accepted,
      p_error_code: result.errorCode ?? null,
    });
    if (submitted.error) {
      log.error('refund_not_recorded', { code: submitted.error.code ?? 'unknown' });
      return json(200, { refundId: refund.refund_id, status: 'pending' });
    }
    log.info('refund_submitted', {
      outcome: result.accepted ? 'pending' : 'failed',
      code: result.accepted ? null : String(result.errorCode),
    });
    return json(200, {
      refundId: refund.refund_id,
      status: result.accepted ? 'pending' : 'failed',
    });
  }),
);
