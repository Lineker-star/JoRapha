import { createClient } from '@supabase/supabase-js';

import { config } from '../config';
import { createFetch } from './supabase';

// The whole list must arrive within this time on a slow network; a download cannot resume.
const DOWNLOAD_TIMEOUT_MS = 90_000;
// The safety removals are small: a stuck request must not delay the next one.
const REMOVALS_TIMEOUT_MS = 15_000;

/**
 * Client for public data only (publishable key). It never reads, sends or refreshes the person's session, so an
 * expired session or a wrong phone clock cannot block the directory. Cookies are not sent either. The server still
 * sees the network (IP) address.
 */
const publicClientWith = (timeoutMs: number, storageKey: string) => {
  const request = createFetch(timeoutMs);
  return createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey,
    },
    global: { fetch: (input, init) => request(input, { ...init, credentials: 'omit' }) },
  });
};

export const publicClient = publicClientWith(DOWNLOAD_TIMEOUT_MS, 'jorapha-public');
export const removalsClient = publicClientWith(REMOVALS_TIMEOUT_MS, 'jorapha-public-removals');
