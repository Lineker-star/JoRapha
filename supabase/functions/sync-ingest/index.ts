// sync-ingest — receives one batch of offline operations from a device (ADR-002).
//
//   Protocol v2 (Step 4.1, body { protocol: 2, device_id, ops }) → api.sync_batch (migration 0032):
//   households, patient profile (field-level merge; identity-critical fields to review), appointment requests.
//   Answers per operation: accepted / duplicate / rejected (reason + remedy key) / conflict (server version).
//   Body at most 1 MB and 100 operations.
//   Protocol v1 (no 'protocol' field, Step 1.4 spike) → api.sync_household_batch, kept for the current CHW app.
//
// 1. Verifies the caller's JWT with Supabase Auth (no service_role key is used for writes).
// 2. Validates the envelope; each operation is validated on its own: an invalid one is rejected in the
//    answer, the valid ones still go through (one bad record never costs the others).
// 3. Calls api.sync_household_batch AS THE CALLER, so role, catchment, device and idempotency checks run in
//    Postgres (migration 0015, tested by supabase/tests/0006_offline_spike.test.sql) in one transaction.
// 4. Status codes the app relies on:
//      200 per-operation results (applied / rejected / conflict + reason code)
//      400 envelope malformed (client bug)            → the app keeps its queue
//      401 not signed in
//      403 { error: DEVICE_UNKNOWN }  → re-register the device, then retry
//      403 { error: DEVICE_REVOKED }  → purge local data
//      403 { error: FORBIDDEN }       → account not allowed (shown, queue kept)
//      503 any other server error     → the app retries later; nothing is dropped
//
// Never logs payloads (they can contain personal data); logs only counts and reason codes.

import { createClient } from 'npm:@supabase/supabase-js@2.119.1';
import { z } from 'npm:zod@4.6.7';

import { APP_VERSION_HEADER, isBelow, readAppVersion } from './appVersion.ts';
import { checkOperation, envelopeV2, type ResultV2, SYNC_LIMITS } from './protocol.ts';
import { log, serveLogged } from '../_shared/log.ts';

const uuid = z.string().uuid();

const householdData = z
  .object({
    catchment_id: uuid.optional(),
    name_or_head: z.string().trim().min(1).max(200).optional(),
    village: z.string().trim().max(150).optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    member_count: z.number().int().min(0).max(100).optional(),
  })
  .strict();

const operation = z
  .object({
    op_id: uuid,
    idempotency_key: z.string().min(8).max(200),
    local_sequence: z.number().int().min(0),
    schema_version: z.literal(1),
    op: z.enum(['insert', 'field_update']),
    entity_id: uuid,
    base_row_version: z.number().int().positive().nullable().optional(),
    client_created_at: z.string().datetime({ offset: true }).optional(),
    data: householdData,
  })
  .strict()
  .refine((o) => o.op !== 'insert' || o.data.catchment_id !== undefined, {
    message: 'insert requires data.catchment_id',
  });

const envelope = z
  .object({
    device_id: uuid,
    ops: z.array(z.unknown()).min(1).max(100),
  })
  .strict();

type Result = {
  op_id: unknown;
  entity_id: unknown;
  state: 'applied' | 'rejected' | 'conflict';
  reason_code: string | null;
  row_version: number | null;
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

Deno.serve(
  serveLogged('sync-ingest', async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });

    const authorization = req.headers.get('Authorization') ?? '';
    if (!authorization.startsWith('Bearer ')) return json(401, { error: 'UNAUTHENTICATED' });

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );

    const { data: userData, error: userError } = await supabase.auth.getUser(
      authorization.slice(7),
    );
    if (userError || !userData.user) return json(401, { error: 'UNAUTHENTICATED' });

    // An app version below the minimum is refused before anything is read: the phone keeps its queue (every app
    // version treats 426 as "try again later") and asks for the update. No header (older builds) or an unreadable
    // minimum: nothing is refused here; the database still checks every operation.
    const sent = readAppVersion(req.headers.get(APP_VERSION_HEADER));
    if (sent) {
      const { data: policy, error: policyError } = await supabase
        .schema('api')
        .rpc('app_version_policy', { p_app: sent.app });
      const minimum = (policy as { minimum_version?: unknown } | null)?.minimum_version;
      if (policyError) log.warn('minimum_version_unreadable');
      else if (isBelow(sent.version, minimum)) {
        log.warn('update_required', { app: sent.app });
        return json(426, { error: 'UPDATE_REQUIRED' });
      }
    }

    const header = req.headers.get('content-length');
    if (header !== null && (!/^\d+$/.test(header) || Number(header) > SYNC_LIMITS.maxBytes)) {
      return json(413, { error: 'BATCH_TOO_LARGE' });
    }
    const text = await readLimited(req, SYNC_LIMITS.maxBytes);
    if (text === null) return json(413, { error: 'BATCH_TOO_LARGE' });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return json(400, { error: 'INVALID_JSON' });
    }

    if (field(body, 'protocol') !== undefined) return handleV2(supabase, body);

    const parsed = envelope.safeParse(body);
    if (!parsed.success) {
      return json(400, {
        error: 'INVALID_ENVELOPE',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })),
      });
    }

    // Validate each operation on its own; remember positions so the answer keeps the device's order.
    const results: (Result | null)[] = parsed.data.ops.map(() => null);
    const valid: { index: number; op: z.infer<typeof operation> }[] = [];
    parsed.data.ops.forEach((raw, index) => {
      const op = operation.safeParse(raw);
      if (op.success) valid.push({ index, op: op.data });
      else
        results[index] = {
          op_id: field(raw, 'op_id') ?? null,
          entity_id: field(raw, 'entity_id') ?? null,
          state: 'rejected',
          reason_code: 'INVALID_PAYLOAD',
          row_version: null,
        };
    });

    if (valid.length > 0) {
      const { data, error } = await supabase.schema('api').rpc('sync_household_batch', {
        p_device_id: parsed.data.device_id,
        p_ops: valid.map((v) => v.op),
      });

      if (error) {
        if (error.code === '42501') {
          const reason = error.message.includes('DEVICE_REVOKED')
            ? 'DEVICE_REVOKED'
            : error.message.includes('DEVICE_UNKNOWN')
              ? 'DEVICE_UNKNOWN'
              : 'FORBIDDEN';
          log.warn('batch_refused', { reason });
          return json(403, { error: reason });
        }
        if (error.code === '22023') return json(400, { error: 'INVALID_ENVELOPE' });
        log.error('database_error', { code: error.code ?? 'unknown' });
        return json(503, { error: 'RETRY_LATER' });
      }

      const serverResults = (data as { results?: unknown } | null)?.results;
      // An answer in another shape: no operation is answered, so the phone keeps its queue and retries.
      if (!Array.isArray(serverResults)) {
        log.error('unexpected_database_answer');
        return json(503, { error: 'RETRY_LATER' });
      }
      valid.forEach((v, i) => {
        results[v.index] = (serverResults as Result[])[i] ?? null;
      });
    }

    const final = results.filter((r): r is Result => r !== null);
    const counts = final.reduce<Record<string, number>>((acc, r) => {
      acc[r.state] = (acc[r.state] ?? 0) + 1;
      return acc;
    }, {});
    log.info('batch_done', { protocol: 1, ops: final.length, ...counts });
    return json(200, { results: final });
  }),
);

function refusal(error: { code?: string; message: string }): Response {
  if (error.code === '42501') {
    const reason = error.message.includes('DEVICE_REVOKED')
      ? 'DEVICE_REVOKED'
      : error.message.includes('DEVICE_UNKNOWN')
        ? 'DEVICE_UNKNOWN'
        : 'FORBIDDEN';
    log.warn('batch_refused', { reason });
    return json(403, { error: reason });
  }
  if (error.code === '22023') return json(400, { error: 'INVALID_ENVELOPE' });
  log.error('database_error', { code: error.code ?? 'unknown' });
  return json(503, { error: 'RETRY_LATER' });
}

// Protocol v2: each operation is checked here, then the valid ones go to the database AS THE CALLER in one call.
async function handleV2(
  supabase: ReturnType<typeof createClient>,
  body: unknown,
): Promise<Response> {
  const parsed = envelopeV2.safeParse(body);
  if (!parsed.success) return json(400, { error: 'INVALID_ENVELOPE' });
  const results: (ResultV2 | null)[] = parsed.data.ops.map(() => null);
  const valid: { index: number; op: unknown }[] = [];
  parsed.data.ops.forEach((raw, index) => {
    const reason = checkOperation(raw, parsed.data.device_id);
    if (reason === null) valid.push({ index, op: raw });
    else
      results[index] = {
        op_id: field(raw, 'op_id') ?? null,
        status: 'rejected',
        reason_code: reason,
        remedy: `sync.remedy.${reason}`,
      };
  });
  if (valid.length > 0) {
    const { data, error } = await supabase.schema('api').rpc('sync_batch', {
      p_device_id: parsed.data.device_id,
      p_ops: valid.map((v) => v.op),
    });
    if (error) return refusal(error);
    const serverResults = (data as { results?: unknown } | null)?.results;
    // An answer in another shape: no operation is answered, so the phone keeps its queue and retries.
    if (!Array.isArray(serverResults)) {
      log.error('unexpected_database_answer');
      return json(503, { error: 'RETRY_LATER' });
    }
    valid.forEach((v, i) => {
      results[v.index] = (serverResults as ResultV2[])[i] ?? null;
    });
  }
  const final = results.filter((r): r is ResultV2 => r !== null);
  const counts = final.reduce<Record<string, number>>((acc, r) => {
    acc[r.status] = (acc[r.status] ?? 0) + 1;
    return acc;
  }, {});
  log.info('batch_done', { protocol: 2, ops: final.length, ...counts });
  return json(200, { results: final });
}

/** Reads the body, stopping as soon as it passes the limit (a chunked upload has no Content-Length). */
async function readLimited(req: Request, limit: number): Promise<string | null> {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(all);
}
