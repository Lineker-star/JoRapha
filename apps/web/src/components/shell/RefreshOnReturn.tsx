'use client';

import { useEffect } from 'react';

import { useRouter } from '@/i18n/navigation';

const AFTER_MS = 60_000;

/**
 * Reads the page again when the person comes back to it after a minute or more: an installed app has no reload button,
 * and a visit cancelled meanwhile must not stay on screen as confirmed. What is typed on the page is kept.
 */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let left = Date.now();
    const onChange = () => {
      if (document.visibilityState === 'hidden') left = Date.now();
      // Without a connection the page would be replaced by the offline page: better to keep it, with its time.
      else if (navigator.onLine && Date.now() - left >= AFTER_MS) router.refresh();
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [router]);
  return null;
}
