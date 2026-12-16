import type { Metadata, Viewport } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Fraunces, Plus_Jakarta_Sans } from 'next/font/google';
import type { ReactNode } from 'react';

import { ServiceWorkerRegistration } from '@/components/pwa/Pwa';
import { AppChrome } from '@/components/shell/AppChrome';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SiteHeader } from '@/components/site/SiteHeader';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { routing } from '@/i18n/routing';
import type { Role } from '@/lib/access';
import { getAuthState } from '@/lib/auth/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import '../globals.css';

// Self-hosted at build time by next/font: no request to Google from the visitor's browser.
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-jakarta',
});
const fraunces = Fraunces({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-fraunces',
});

export const dynamicParams = false;

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LocaleParams): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale });
  return {
    title: t('common.appName'),
    description: t('common.tagline'),
    manifest: '/manifest.webmanifest',
    icons: {
      icon: [
        { url: '/icons/icon.svg', type: 'image/svg+xml' },
        { url: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' },
      ],
      apple: '/icons/apple-touch-icon.png',
    },
    appleWebApp: { capable: true, title: t('common.appName'), statusBarStyle: 'default' },
  };
}

/** Who is signed in, for the menus only: every page and the database check access themselves. */
async function frameState(): Promise<{ signedIn: boolean; roles: Role[]; unread: number | null }> {
  try {
    const { signedIn, roles } = await getAuthState();
    if (!signedIn) return { signedIn, roles, unread: 0 };
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .schema('api')
      .rpc('my_unread_notifications', { p_limit: 1 });
    if (error) return { signedIn, roles, unread: null };
    const first = (data as { unread_total: number }[] | null)?.[0];
    return { signedIn, roles, unread: first?.unread_total ?? 0 };
  } catch {
    // Supabase not configured (a build without NEXT_PUBLIC_SUPABASE_*): the website frame.
    return { signedIn: false, roles: [], unread: 0 };
  }
}

export const viewport: Viewport = {
  themeColor: '#172554',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function LocaleLayout({
  children,
  params,
}: LocaleParams & { children: ReactNode }) {
  const locale = await resolveLocaleParam(params);
  const state = await frameState();
  return (
    <html lang={locale} className={`${jakarta.variable} ${fraunces.variable}`}>
      <body className="font-sans antialiased">
        <NextIntlClientProvider>
          <ServiceWorkerRegistration />
          <AppChrome {...state} header={<SiteHeader />} footer={<SiteFooter />}>
            {children}
          </AppChrome>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
