'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { buttonClass } from '@/components/credentialing/buttonClass';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

/** Registers the service worker (public/sw.js) in production builds only. */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // The site works without it; only installation and the offline page are lost.
    });
  }, []);
  return null;
}

function isIosBrowser(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) && !('standalone' in navigator && navigator.standalone);
}

/**
 * "Install JoRapha" on browsers that support it (Android Chrome, desktop Chrome/Edge); on iPhone, how to add it to the
 * home screen. Nothing when the app is already installed.
 */
export function InstallButton() {
  const t = useTranslations('pwa');
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(display-mode: standalone)').matches) return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const timer = window.setTimeout(() => setIos(isIosBrowser()), 0);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.clearTimeout(timer);
    };
  }, []);

  if (prompt) {
    return (
      <button
        type="button"
        className={buttonClass('secondary')}
        onClick={() => {
          void prompt.prompt();
          setPrompt(null);
        }}
      >
        {t('install')}
      </button>
    );
  }
  return ios ? <p className="text-sm text-ink-600">{t('iosHint')}</p> : null;
}
