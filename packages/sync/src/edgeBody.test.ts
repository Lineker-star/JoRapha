import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// Threat model E4: function bodies are read with a hard limit, also when chunked (no Content-Length). Loaded from the
// function sources through a variable path, so tsc does not type-check Deno code in this package.
const FUNCTIONS = new URL('../../../supabase/functions', import.meta.url).href;
const { readLimited } = (await import(/* @vite-ignore */ `${FUNCTIONS}/_shared/body.ts`)) as {
  readLimited: (req: Request, limit: number) => Promise<string | null>;
};
// sync-ingest's own limit, read from its source (protocol.ts imports npm: packages that only Deno resolves).
const protocolSource = readFileSync(fileURLToPath(`${FUNCTIONS}/sync-ingest/protocol.ts`), 'utf8');
const SYNC_LIMITS = {
  maxBytes: Number(/maxBytes:\s*([\d_]+)/.exec(protocolSource)?.[1]?.replaceAll('_', '')),
};

/** A chunked request (a stream, no Content-Length) that counts how many chunks were pulled. */
function chunkedRequest(chunks: Uint8Array[]) {
  let pulled = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks[pulled];
      pulled += 1;
      if (next) controller.enqueue(next);
      else controller.close();
    },
  });
  const req = new Request('http://localhost/fn', {
    method: 'POST',
    body,
    duplex: 'half',
  } as RequestInit);
  return { req, pulled: () => pulled };
}

const bytes = (n: number) => new Uint8Array(n).fill(0x61); // "a"

describe('readLimited', () => {
  it('reads the sync limit from sync-ingest', () => {
    expect(SYNC_LIMITS.maxBytes).toBe(1_048_576);
  });

  it('refuses a 1.1 MB chunked body at the sync limit and stops reading early', async () => {
    const chunks = Array.from({ length: 11 }, () => bytes(110_000)); // 1.21 MB in 11 chunks
    const { req, pulled } = chunkedRequest(chunks);
    expect(req.headers.get('content-length')).toBeNull();
    expect(await readLimited(req, SYNC_LIMITS.maxBytes)).toBeNull();
    // 1 048 576 bytes is passed during the 10th chunk: the 11th is never pulled.
    expect(pulled()).toBeLessThanOrEqual(10);
  });

  it('accepts a body of exactly the limit and returns its text', async () => {
    const { req } = chunkedRequest([bytes(4000), bytes(96)]);
    expect(await readLimited(req, 4096)).toBe('a'.repeat(4096));
  });

  it('refuses one byte over the limit', async () => {
    const { req } = chunkedRequest([bytes(4096), bytes(1)]);
    expect(await readLimited(req, 4096)).toBeNull();
  });

  it('decodes UTF-8 split across chunks', async () => {
    const text = 'Bertoua — café';
    const all = new TextEncoder().encode(text);
    const { req } = chunkedRequest([all.slice(0, 9), all.slice(9)]);
    expect(await readLimited(req, 1024)).toBe(text);
  });

  it('gives an empty string for a request without a body', async () => {
    expect(await readLimited(new Request('http://localhost/fn', { method: 'POST' }), 10)).toBe('');
  });
});

describe('every function reads its request body through readLimited', () => {
  const dir = fileURLToPath(FUNCTIONS);
  const functions = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
    .map((entry) => entry.name);

  it('finds the functions', () => {
    expect(functions.length).toBeGreaterThanOrEqual(8);
  });

  it.each(functions)('%s reads no request body without a limit', (name) => {
    // index.ts must exist; every non-test source file in the folder is scanned.
    const files = readdirSync(`${dir}/${name}`);
    expect(files).toContain('index.ts');
    for (const file of files.filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
      const source = readFileSync(`${dir}/${name}/${file}`, 'utf8');
      expect(source, `${name}/${file}`).not.toMatch(
        /\b(req|request)\.(text|json|arrayBuffer|formData|blob|clone)\s*\(/,
      );
      expect(source, `${name}/${file}`).not.toMatch(/\b(req|request)\.body\b/);
    }
  });
});
