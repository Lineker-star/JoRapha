'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

import { buttonClass } from '@/components/credentialing/buttonClass';

import { useInstalled, useInstallPrompt, usePlatform } from './installPrompt';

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

/**
 * "Install JoRapha" on browsers that support it (Android Chrome, desktop Chrome/Edge); on iPhone, how to add it to the
 * home screen. Nothing when the app is already installed.
 */
export function InstallButton() {
  const t = useTranslations('pwa');
  const install = useInstallPrompt();
  const platform = usePlatform();
  const installed = useInstalled();
  if (installed) return null;
  if (install)
    return (
      <button type="button" className={buttonClass('secondary')} onClick={install}>
        {t('install')}
      </button>
    );
  return platform === 'ios' ? <p className="text-sm text-ink-600">{t('iosHint')}</p> : null;
}
