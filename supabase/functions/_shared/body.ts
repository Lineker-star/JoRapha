// Request bodies with a hard size limit. Reads the stream and stops as soon as it passes the limit, so a chunked
// upload (no Content-Length) cannot make a function hold an unbounded body in memory (threat model E4). Web APIs
// only (no Deno globals), so the unit tests in packages/sync can load it.

/** The body as text, or null when it is larger than `limit` bytes. */
export async function readLimited(req: Request, limit: number): Promise<string | null> {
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
