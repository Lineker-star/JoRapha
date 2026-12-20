import { afterEach, describe, expect, it, vi } from 'vitest';

// @ts-expect-error -- the Edge Function file is Deno code outside this package; it imports only node: built-ins.
import * as edge from '../../../supabase/functions/_shared/log.ts';

type Fields = Record<string, unknown>;
const { CORRELATION_HEADER, correlationIdOf, formatLine, log, serveLogged } = edge as {
  CORRELATION_HEADER: string;
  correlationIdOf: (req: Request) => string;
  formatLine: (
    level: string,
    event: string,
    fields: Fields | undefined,
    ctx: { fn: string; correlationId: string } | undefined,
    now?: Date,
  ) => string;
  log: {
    info: (event: string, fields?: Fields) => void;
    warn: (event: string, fields?: Fields) => void;
  };
  serveLogged: (
    fn: string,
    handler: (req: Request) => Response | Promise<Response>,
  ) => (req: Request) => Promise<Response>;
};

const ctx = { fn: 'sync-ingest', correlationId: 'abc12345' };
const at = new Date('2026-12-20T10:00:00.000Z');

afterEach(() => vi.restoreAllMocks());

describe('Edge Function structured logs (playbook 13.3)', () => {
  it('writes one JSON line with the function, the correlation id and the event', () => {
    expect(
      JSON.parse(formatLine('warn', 'batch_refused', { reason: 'DEVICE_REVOKED' }, ctx, at)),
    ).toEqual({
      ts: '2026-12-20T10:00:00.000Z',
      level: 'warn',
      fn: 'sync-ingest',
      correlation_id: 'abc12345',
      event: 'batch_refused',
      reason: 'DEVICE_REVOKED',
    });
  });

  it('drops fields that could carry personal data, and anything that is not a scalar', () => {
    const line = JSON.parse(
      formatLine(
        'info',
        'done',
        {
          ops: 3,
          patient_name: 'Test Patient 001',
          phone: '+237600000000',
          body: '{"note":"x"}',
          free_text: 'x',
          access_token: 'x',
          nested: { a: 1 } as unknown as string,
          'Bad Key': 'x',
          fn: 'spoofed',
        },
        ctx,
        at,
      ),
    ) as Fields;
    expect(line).toMatchObject({ ops: 3, fn: 'sync-ingest', dropped_fields: 8 });
    expect(JSON.stringify(line)).not.toMatch(/Test Patient|\+237|spoofed/);
  });

  it('cuts long strings, refuses an odd event name and keeps numbers finite', () => {
    const line = JSON.parse(
      formatLine('error', 'Bad event!', { code: 'x'.repeat(500), ms: Number.NaN }, undefined, at),
    ) as Fields;
    expect(line.event).toBe('invalid_event');
    expect((line.code as string).length).toBe(120);
    expect(line.ms).toBeNull();
    expect(line.fn).toBe('unknown');
  });

  it('keeps a UUID correlation id from the caller, replaces anything else (a phone number too)', () => {
    const plain = new Request('https://x', {
      headers: { [CORRELATION_HEADER]: '0b6a3c1e-2d4f-4a5b-8c6d-7e8f9a0b1c2d' },
    });
    expect(correlationIdOf(plain)).toBe('0b6a3c1e-2d4f-4a5b-8c6d-7e8f9a0b1c2d');
    const odd = new Request('https://x', { headers: { [CORRELATION_HEADER]: '237690000000' } });
    expect(correlationIdOf(odd)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('tags every line inside a request and answers with the correlation id', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((t: string) => void lines.push(t));
    vi.spyOn(console, 'warn').mockImplementation((t: string) => void lines.push(t));
    const handler = serveLogged('sync-ingest', () => {
      log.warn('batch_refused', { reason: 'DEVICE_UNKNOWN' });
      return new Response('{}', { status: 403 });
    });
    const res = await handler(
      new Request('https://x', {
        method: 'POST',
        headers: { [CORRELATION_HEADER]: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f' },
      }),
    );
    expect(res.status).toBe(403);
    expect(res.headers.get(CORRELATION_HEADER)).toBe('1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f');
    const parsed = lines.map((l) => JSON.parse(l) as Fields);
    expect(parsed.map((p) => p.event)).toEqual(['batch_refused', 'request']);
    expect(
      parsed.every(
        (p) =>
          p.correlation_id === '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f' && p.fn === 'sync-ingest',
      ),
    ).toBe(true);
    expect(parsed[1]).toMatchObject({ method: 'POST', status: 403 });
  });

  it('answers 500 and logs only the error type when the handler throws', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((t: string) => void lines.push(t));
    vi.spyOn(console, 'error').mockImplementation((t: string) => void lines.push(t));
    const res = await serveLogged('payments-webhook', () => {
      throw new TypeError('patient Test Patient 001 broke it');
    })(new Request('https://x', { method: 'POST' }));
    expect(res.status).toBe(500);
    expect(lines.join('\n')).not.toContain('Test Patient');
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({
      event: 'unhandled',
      error_type: 'TypeError',
    });
  });
});
