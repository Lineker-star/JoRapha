import { NextResponse } from 'next/server';

import { checkHealth } from '@/lib/health/check';

// Checked every 5 minutes by the uptime monitor (docs/ops/slo.md): 200 when the web app and the database answer,
// 503 otherwise. Never cached; outside the locale routing (the proxy skips /api).
export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const health = await checkHealth({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    commit: process.env.VERCEL_GIT_COMMIT_SHA,
  });
  return NextResponse.json(health, {
    status: health.status === 'ok' ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  });
}
