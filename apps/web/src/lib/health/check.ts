/**
 * Health of the platform for uptime monitoring (playbook 13.3, docs/ops/slo.md): the web app answers, and the
 * database answers through the API within the time limit. The probe is a public RPC (api.app_version_policy,
 * migration 0056, readable by anon): no sign-in, no personal data, one primary-key read.
 *
 * The answer holds only states and a latency: nothing about users or data, and not the deployed commit (the
 * repository is public; the commit would tell when a fix is live).
 */
export type HealthState = 'ok' | 'down';
export type Health = {
  status: HealthState;
  database: HealthState;
  database_ms: number | null;
  checked_at: string;
};

export const DATABASE_TIMEOUT_MS = 3000;

type Options = {
  url: string | undefined;
  publishableKey: string | undefined;
  fetchImpl?: typeof fetch;
  now?: () => number;
};

async function probeDatabase(
  url: string,
  publishableKey: string,
  fetchImpl: typeof fetch,
): Promise<boolean> {
  try {
    const response = await fetchImpl(`${url.replace(/\/$/, '')}/rest/v1/rpc/app_version_policy`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        authorization: `Bearer ${publishableKey}`,
        'content-type': 'application/json',
        'content-profile': 'api',
        'accept-profile': 'api',
      },
      body: JSON.stringify({ p_app: 'patient' }),
      cache: 'no-store',
      signal: AbortSignal.timeout(DATABASE_TIMEOUT_MS),
    });
    // Drain the body so the connection is released; its content does not matter.
    await response.arrayBuffer().catch(() => undefined);
    return response.ok;
  } catch {
    return false;
  }
}

export async function checkHealth({
  url,
  publishableKey,
  fetchImpl = fetch,
  now = Date.now,
}: Options): Promise<Health> {
  const started = now();
  const databaseUp =
    url && publishableKey ? await probeDatabase(url, publishableKey, fetchImpl) : false;
  const database: HealthState = databaseUp ? 'ok' : 'down';
  return {
    status: database,
    database,
    database_ms: databaseUp ? now() - started : null,
    checked_at: new Date(now()).toISOString(),
  };
}

export const SHARED_FOR_MS = 15_000;

/**
 * One probe shared by all callers for a short time: anonymous traffic on /api/health costs at most one database
 * call per instance every 15 s, and concurrent callers wait for the same probe (enough for a 5-minute monitor).
 */
export function sharedHealth(
  check: () => Promise<Health>,
  { ttlMs = SHARED_FOR_MS, now = Date.now }: { ttlMs?: number; now?: () => number } = {},
): () => Promise<Health> {
  let last: { at: number; result: Promise<Health> } | null = null;
  return () => {
    if (last && now() - last.at < ttlMs) return last.result;
    const result = check();
    last = { at: now(), result };
    return result;
  };
}
