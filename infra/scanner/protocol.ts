// Pure parts of the scanner service (no imports, so Vitest can test them too:
// apps/web/src/lib/credentialing/scanner.test.ts).

export const MAX_BYTES = 10 * 1024 * 1024;
/** Older virus definitions than this are refused: "clean" would mean little. */
export const MAX_DEFINITION_AGE_HOURS = 72;

/** clamd INSTREAM: the command, then [4-byte length][data] chunks, then a zero length. */
export function instreamFrames(bytes: Uint8Array, chunkSize = 64 * 1024): Uint8Array[] {
  const frames: Uint8Array[] = [new TextEncoder().encode('zINSTREAM\0')];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, chunk.length);
    frames.push(length, chunk);
  }
  frames.push(new Uint8Array(4));
  return frames;
}

/**
 * Only the exact "stream: OK" means clean, and only "... FOUND" means infected. Anything else (an error, a size
 * limit, an empty answer) is neither: the file must be refused for now. "unscannable" is a file that can never be
 * scanned completely (too large once unpacked, or encrypted): refused, but nobody is told that it is infected.
 */
export function parseScanReply(reply: string): 'clean' | 'infected' | 'unscannable' | null {
  const text = reply.replace(/\0/g, '').trim();
  if (text === 'stream: OK') return 'clean';
  if (/^stream: Heuristics\.(Limits|Encrypted)\..+ FOUND$/.test(text)) return 'unscannable';
  return /^stream: .+ FOUND$/.test(text) ? 'infected' : null;
}

/** True only when clamd's VERSION answer ("ClamAV 1.x/27000/Mon Nov 30 08:00:00 2026") has recent definitions. */
export function definitionsAreRecent(version: string, nowMs: number): boolean {
  const date = version.replace(/\0/g, '').trim().split('/')[2];
  const built = date ? Date.parse(`${date} UTC`) : NaN;
  const ageHours = (nowMs - built) / 3_600_000;
  // A little in the future is a clock difference; more means one of the clocks is wrong.
  return ageHours > -24 && ageHours < MAX_DEFINITION_AGE_HOURS;
}
