// Scanner service: a small authenticated HTTP door in front of clamd, which has no authentication of its own.
//   POST /scan    Authorization: Bearer <SCANNER_TOKEN>, body = the file  ->  200 { status, sha256 }
//   GET  /health  ->  200 when clamd answers with recent definitions, otherwise 503
// Runs with Node 22.18+ (TypeScript type stripping), no dependencies, behind Caddy (TLS). See README.md.
// This service keeps files in memory only. clamd also writes them to its temporary folder, which compose.yaml puts
// in memory. Never logs file content, names or tokens.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { connect } from 'node:net';

import { definitionsAreRecent, instreamFrames, MAX_BYTES, parseScanReply } from './protocol.ts';

const token = process.env.SCANNER_TOKEN ?? '';
if (token.length < 32) throw new Error('SCANNER_TOKEN must have at least 32 characters');
const clamd = {
  host: process.env.CLAMD_HOST ?? 'clamav',
  port: Number(process.env.CLAMD_PORT ?? 3310),
};
const CLAMD_TIMEOUT_MS = 30_000;
const MAX_PARALLEL = 4;
let running = 0;

const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest();
const expected = hash(`Bearer ${token}`);

/** Sends frames to clamd and returns its whole answer. Rejects on any error or timeout. */
function ask(frames: readonly Uint8Array[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(clamd);
    const answer: Buffer[] = [];
    socket.setTimeout(CLAMD_TIMEOUT_MS, () => socket.destroy(new Error('clamd timeout')));
    socket.on('error', reject);
    socket.on('data', (part: Buffer) => answer.push(part));
    socket.on('end', () => resolve(Buffer.concat(answer).toString('utf8')));
    socket.on('close', () => reject(new Error('clamd closed the connection')));
    socket.on('connect', () => {
      for (const frame of frames) socket.write(frame);
    });
  });
}

async function ready(): Promise<boolean> {
  return definitionsAreRecent(await ask([Buffer.from('zVERSION\0')]), Date.now());
}

/**
 * For /health only, which needs no token: one check at a time, reused for 10 seconds after it finishes. Uses a clock
 * that cannot move back. Scans always check again.
 */
let checking: Promise<boolean> | null = null;
let lastHealth = { at: -Infinity, ok: false };
function cachedHealth(): Promise<boolean> {
  if (performance.now() - lastHealth.at < 10_000) return Promise.resolve(lastHealth.ok);
  checking ??= ready()
    .catch(() => false)
    .then((ok) => {
      lastHealth = { at: performance.now(), ok };
      checking = null;
      return ok;
    });
  return checking;
}

/** The request body, or null when it is larger than allowed. */
async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

function send(res: ServerResponse, status: number, body: object): void {
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    // The rest of a refused body is never read.
    ...(status >= 400 ? { connection: 'close' } : {}),
  });
  res.end(JSON.stringify(body));
}

async function scan(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Hashes have equal length, so the comparison takes the same time for any token.
  if (!timingSafeEqual(hash(req.headers.authorization ?? ''), expected)) {
    return send(res, 401, { error: 'UNAUTHENTICATED' });
  }
  if (Number(req.headers['content-length'] ?? 0) > MAX_BYTES) {
    return send(res, 413, { error: 'TOO_LARGE' });
  }
  if (running >= MAX_PARALLEL) return send(res, 503, { error: 'BUSY' });
  running++;
  try {
    const body = await readBody(req);
    if (body === null) return send(res, 413, { error: 'TOO_LARGE' });
    if (body.length === 0) return send(res, 400, { error: 'EMPTY' });
    if (!(await ready())) return send(res, 503, { error: 'DEFINITIONS_OUT_OF_DATE' });
    const status = parseScanReply(await ask(instreamFrames(body)));
    if (!status) return send(res, 503, { error: 'SCAN_FAILED' });
    console.log(`scan: ${status}`);
    // The hash ties the answer to exactly these bytes.
    send(res, 200, { status, sha256: hash(body).toString('hex') });
  } finally {
    running--;
  }
}

const server = createServer((req, res) => {
  const handle = async () => {
    if (req.method === 'POST' && req.url === '/scan') return scan(req, res);
    if (req.method === 'GET' && req.url === '/health') {
      const ok = await cachedHealth();
      return send(res, ok ? 200 : 503, { ok });
    }
    send(res, 404, { error: 'NOT_FOUND' });
  };
  handle().catch(() => {
    console.error('scan: failed');
    if (res.headersSent) res.destroy();
    else send(res, 503, { error: 'SCAN_FAILED' });
  });
});
server.requestTimeout = 60_000;
server.headersTimeout = 10_000;
server.listen(Number(process.env.PORT ?? 8080), () => console.log('scanner: listening'));
