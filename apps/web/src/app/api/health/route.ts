import { NextResponse } from 'next/server';

import { checkHealth, sharedHealth } from '@/lib/health/check';

// Checked every 5 minutes by the uptime monitor (docs/ops/slo.md): 200 when the web app and the database answer,
// 503 otherwise. Not cached by browsers or CDNs; one probe is shared per instance for 15 s (sharedHealth) so anonymous
// traffic cannot multiply database calls. Outside the locale routing (the proxy skips /api).
export const dynamic = 'force-dynamic';

const health = sharedHealth(() =>
  checkHealth({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  }),
);

export async function GET(): Promise<NextResponse> {
  const result = await health();
  return NextResponse.json(result, {
    status: result.status === 'ok' ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  });
}
