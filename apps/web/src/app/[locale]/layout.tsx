import type { Metadata, Viewport } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { AccountLink } from '@/components/auth/AccountLink';
import { LocaleSwitcher } from '@/components/LocaleSwitcher';
import { ServiceWorkerRegistration } from '@/components/pwa/Pwa';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { routing } from '@/i18n/routing';

import '../globals.css';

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
    icons: { icon: '/icons/icon-192.png', apple: '/icons/apple-touch-icon.png' },
    appleWebApp: { capable: true, title: t('common.appName'), statusBarStyle: 'default' },
  };
}

export const viewport: Viewport = {
  themeColor: '#0b8466',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function LocaleLayout({
  children,
  params,
}: LocaleParams & { children: ReactNode }) {
  const locale = await resolveLocaleParam(params);
  const t = await getTranslations();

  return (
    <html lang={locale}>
      <body className="min-h-screen font-sans antialiased">
        <NextIntlClientProvider>
          <ServiceWorkerRegistration />
          <header className="border-b border-slate-200">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
              <Link href="/" className="text-lg font-semibold text-brand-700">
                {t('common.appName')}
              </Link>
              <div className="flex items-center gap-2">
                <AccountLink />
                <LocaleSwitcher />
              </div>
            </div>
          </header>
          <main>{children}</main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
