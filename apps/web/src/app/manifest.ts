import { messages } from '@jorapha/i18n';
import type { MetadataRoute } from 'next';

/** Web app manifest: makes the site installable on phones (playbook: patient web/PWA). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: messages.fr.common.appName,
    short_name: messages.fr.common.appName,
    description: `${messages.fr.common.tagline} / ${messages.en.common.tagline}`,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ffffff',
    theme_color: '#0b8466',
    lang: 'fr',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
