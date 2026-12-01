// Client of the self-hosted scanner (infra/scanner). No imports, so Vitest can test it too:
// apps/web/src/lib/credentialing/scanner.test.ts. Every problem fails closed.

export interface ScannerConfig {
  url: string;
  token: string;
}

const SCAN_TIMEOUT_MS = 45_000;

/** Both settings, or null. The scanner must use https, and the token must be long enough to resist guessing. */
export function scannerConfig(
  url: string | undefined,
  token: string | undefined,
): ScannerConfig | null {
  if (!url || !token || token.length < 32) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? { url, token }
      : null;
  } catch {
    return null;
  }
}

/**
 * Scans exactly these bytes. "failed" covers everything that is not a clear answer about them: a network error, a
 * redirect, a timeout, an error status, an unknown status, or a hash of other bytes.
 */
export async function scanBytes(
  bytes: Uint8Array,
  sha256: string,
  config: ScannerConfig,
  send: typeof fetch = fetch,
): Promise<'clean' | 'infected' | 'unscannable' | 'failed'> {
  try {
    const response = await send(config.url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.token}`,
        'content-type': 'application/octet-stream',
      },
      body: bytes as Uint8Array<ArrayBuffer>,
      // A redirect could send a personal document, or the token, somewhere else.
      redirect: 'error',
      signal: AbortSignal.timeout(SCAN_TIMEOUT_MS),
    });
    if (response.status !== 200) return 'failed';
    const answer = (await response.json()) as { status?: unknown; sha256?: unknown } | null;
    if (answer?.sha256 !== sha256) return 'failed';
    switch (answer.status) {
      case 'clean':
      case 'infected':
      case 'unscannable':
        return answer.status;
      default:
        return 'failed';
    }
  } catch {
    return 'failed';
  }
}
