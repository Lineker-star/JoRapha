import { messages } from '@jorapha/i18n';
import type { MetadataRoute } from 'next';

/** Web app manifest: makes the site installable on phones (playbook: patient web/PWA). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: messages.fr.common.appName,
    short_name: messages.fr.common.appName,
    description: `${messages.fr.common.tagline} / ${messages.en.common.tagline}`,
    id: '/',
    // The home of the person's own area, or the sign-in page.
    start_url: '/start',
    scope: '/',
    display: 'standalone',
    // Tablets are often held sideways.
    orientation: 'any',
    background_color: '#e0f2fe',
    theme_color: '#e0f2fe',
    lang: 'fr',
    categories: ['health', 'medical'],
    shortcuts: [
      { name: messages.fr.app.nav.book, url: '/patient/book' },
      { name: messages.fr.app.nav.appointments, url: '/patient/appointments' },
      { name: messages.fr.app.nav.findCare, url: '/directory' },
    ],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
