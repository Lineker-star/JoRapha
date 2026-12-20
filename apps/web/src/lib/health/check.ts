/**
 * Health of the platform for uptime monitoring (playbook 13.3, docs/ops/slo.md): the web app answers, and the
 * database answers through the API within the time limit. The probe is a public RPC (api.app_version_policy,
 * migration 0056, readable by anon): no sign-in, no personal data, one primary-key read.
 *
 * The answer holds only states, a latency and the deployed commit: nothing about users or data.
 */
export type HealthState = 'ok' | 'down';
export type Health = {
  status: HealthState;
  database: HealthState;
  database_ms: number | null;
  commit: string | null;
  checked_at: string;
};

export const DATABASE_TIMEOUT_MS = 3000;

type Options = {
  url: string | undefined;
  publishableKey: string | undefined;
  commit?: string | undefined;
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
  commit,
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
    commit: commit && /^[0-9a-f]{7,40}$/.test(commit) ? commit.slice(0, 7) : null,
    checked_at: new Date(now()).toISOString(),
  };
}
