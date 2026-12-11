'use client';

import { createBrowserClient } from '@supabase/ssr';

import { supabaseEnv } from './env';

let client: ReturnType<typeof createBrowserClient> | null = null;

/**
 * Supabase client in the browser, with the caller's own session (publishable key + session cookie). Used only for
 * Realtime delivery and uploads to Storage; every rule is enforced by RLS and Storage policies.
 */
export function supabaseBrowser() {
  if (!client) {
    const { url, publishableKey } = supabaseEnv();
    client = createBrowserClient(url, publishableKey);
  }
  return client;
}
