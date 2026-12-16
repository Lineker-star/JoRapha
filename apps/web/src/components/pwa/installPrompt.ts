'use client';

import { useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

// The browser offers installation once, possibly before a button is on screen: one shared place keeps the offer.
let offer: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer = event as InstallPromptEvent;
    tell();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    tell();
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Opens the browser's own "install" question, or null when this browser does not offer it. */
export function useInstallPrompt(): (() => void) | null {
  const current = useSyncExternalStore(
    subscribe,
    () => offer,
    () => null,
  );
  if (!current) return null;
  return () => {
    void current.prompt();
    offer = null;
    tell();
  };
}

export type Platform = 'android' | 'ios' | 'other';

/** iPadOS says it is a Mac, so a Mac with a touch screen is an iPad. */
export function platformOf(userAgent: string, touchPoints: number): Platform {
  if (/Android/i.test(userAgent)) return 'android';
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios';
  if (/Macintosh/.test(userAgent) && touchPoints > 1) return 'ios';
  return 'other';
}

const never = () => () => undefined;
/** Null while the server renders: both phones are shown until the browser knows better. */
export function usePlatform(): Platform | null {
  return useSyncExternalStore(
    never,
    () => platformOf(navigator.userAgent, navigator.maxTouchPoints),
    () => null,
  );
}

/** Already opened as an installed app. */
export function useInstalled(): boolean {
  return useSyncExternalStore(
    never,
    () => window.matchMedia('(display-mode: standalone)').matches,
    () => false,
  );
}
