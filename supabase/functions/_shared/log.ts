// Structured logs for the Edge Functions (playbook 13.3): one JSON line per event, with the function name and the
// request's correlation id, so one request can be followed across functions and the database.
//
//   Deno.serve(serveLogged('sync-ingest', async (req) => { ... log.warn('batch_refused', { reason }) ... }));
//
// The correlation id comes from the caller's `x-correlation-id` header when it is a UUID (apps and the web may
// send one), otherwise a new UUID; it is sent back in the same header so support can quote it.
//
// No personal health data in logs (CLAUDE.md): fields are scalars only, strings are cut to 120 characters, and keys
// that could carry personal data (name, phone, email, body, payload, note, text, message, address, token, secret,
// password, key) are dropped and only counted. Callers log codes and counts, never request or record contents.
// Only `node:` built-ins, so the same file runs in Deno and in Vitest.
import { AsyncLocalStorage } from 'node:async_hooks';

export const CORRELATION_HEADER = 'x-correlation-id';

type Level = 'info' | 'warn' | 'error';
export type LogFields = Record<string, string | number | boolean | null | undefined>;
type Context = { fn: string; correlationId: string };

const context = new AsyncLocalStorage<Context>();

// Only a UUID from the caller: free text (a phone number, a name) never becomes part of every log line.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const PERSONAL =
  /name|phone|email|body|payload|note|text|message|address|token|secret|password|key/;
const RESERVED = new Set(['ts', 'level', 'fn', 'correlation_id', 'event']);
const MAX_STRING = 120;

/** The caller's correlation id when it is a UUID, otherwise a new one. */
export function correlationIdOf(req: Request): string {
  const sent = req.headers.get(CORRELATION_HEADER);
  return sent && UUID.test(sent) ? sent.toLowerCase() : crypto.randomUUID();
}

/** The JSON line for one event (exported for tests). */
export function formatLine(
  level: Level,
  event: string,
  fields: LogFields | undefined,
  ctx: Context | undefined,
  now: Date = new Date(),
): string {
  const line: Record<string, string | number | boolean | null> = {
    ts: now.toISOString(),
    level,
    fn: ctx?.fn ?? 'unknown',
    correlation_id: ctx?.correlationId ?? null,
    event: KEY.test(event) ? event : 'invalid_event',
  };
  let dropped = 0;
  for (const [key, value] of Object.entries(fields ?? {})) {
    if (value === undefined) continue;
    if (!KEY.test(key) || RESERVED.has(key) || PERSONAL.test(key)) {
      dropped += 1;
      continue;
    }
    if (typeof value === 'string') line[key] = value.slice(0, MAX_STRING);
    else if (typeof value === 'number') line[key] = Number.isFinite(value) ? value : null;
    else if (typeof value === 'boolean' || value === null) line[key] = value;
    else dropped += 1;
  }
  if (dropped > 0) line.dropped_fields = dropped;
  return JSON.stringify(line);
}

function write(level: Level, event: string, fields?: LogFields): void {
  const text = formatLine(level, event, fields, context.getStore());
  if (level === 'error') console.error(text);
  else if (level === 'warn') console.warn(text);
  else console.log(text);
}

export const log = {
  info: (event: string, fields?: LogFields) => write('info', event, fields),
  warn: (event: string, fields?: LogFields) => write('warn', event, fields),
  error: (event: string, fields?: LogFields) => write('error', event, fields),
};

/**
 * Wraps a function's handler: every log line inside carries the function name and the correlation id, the answer
 * carries the id in `x-correlation-id`, and one `request` line records method, status and duration. An exception is
 * logged by its type only (its message could hold data) and answered 500.
 */
export function serveLogged(
  fn: string,
  handler: (req: Request) => Response | Promise<Response>,
): (req: Request) => Promise<Response> {
  return (req) => {
    const ctx = { fn, correlationId: correlationIdOf(req) };
    return context.run(ctx, async () => {
      // Measured until the handler returns: every function answers with a small fixed body, not a stream.
      const started = Date.now();
      let response: Response;
      try {
        response = await handler(req);
      } catch (e) {
        log.error('unhandled', { error_type: e instanceof Error ? e.name : typeof e });
        response = new Response(JSON.stringify({ error: 'INTERNAL' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        });
      }
      log.info('request', {
        method: req.method,
        status: response.status,
        duration_ms: Date.now() - started,
      });
      const headers = new Headers(response.headers);
      headers.set(CORRELATION_HEADER, ctx.correlationId);
      // Re-wrapped to add the header. Not for a WebSocket upgrade (status 101) or Response.error() (status 0):
      // a function that needs either must not use this wrapper.
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    });
  };
}
