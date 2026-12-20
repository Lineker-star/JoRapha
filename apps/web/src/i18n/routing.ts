import { defaultLocale, locales } from '@jorapha/i18n';
import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: 'always',
  // The language cookie holds only "fr" or "en". Sent over HTTPS only in production (security scan, ZAP 10011);
  // it cannot be HttpOnly because next-intl's links set it in the browser when the language is switched.
  localeCookie: { secure: process.env.NODE_ENV === 'production' },
});
