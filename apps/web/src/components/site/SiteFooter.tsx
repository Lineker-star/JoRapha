import { getTranslations } from 'next-intl/server';

import { Icon } from '@/components/ui/Icon';
import { LogoMark } from '@/components/ui/Logo';
import { Link } from '@/i18n/navigation';

export async function SiteFooter() {
  const t = await getTranslations();
  const columns = [
    {
      title: t('site.footer.patients'),
      links: [
        { href: '/sign-up', label: t('site.footer.createAccount') },
        { href: '/directory', label: t('site.footer.findFacility') },
        { href: '/privacy', label: t('site.footer.privacy') },
      ],
    },
    {
      title: t('site.footer.professionals'),
      links: [
        { href: '/apply', label: t('site.footer.apply') },
        { href: '/register-facility', label: t('register.title') },
        { href: '/sign-in', label: t('site.footer.staffSignIn') },
      ],
    },
    {
      title: t('site.footer.platform'),
      links: [
        { href: '/about', label: t('site.footer.about') },
        { href: '/help', label: t('site.footer.help') },
        { href: '/terms', label: t('site.footer.terms') },
      ],
    },
  ];
  return (
    <footer className="print:hidden">
      <div className="bg-accent-50">
        <p className="mx-auto flex max-w-6xl items-start gap-3 px-4 py-3 text-sm font-medium text-accent-700">
          <Icon name="alert" className="mt-0.5 h-5 w-5 shrink-0" />
          {t('pwa.offline.emergency')}
        </p>
      </div>
      <div className="bg-brand-100 text-brand-950">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <div className="flex items-center gap-2">
              <LogoMark className="h-8 w-8" />
              <span className="font-display text-xl font-semibold">{t('common.appName')}</span>
            </div>
            <p className="mt-3 max-w-sm text-sm text-brand-900">{t('common.tagline')}</p>
            <p className="mt-2 max-w-sm text-sm text-brand-900">{t('site.footer.pilot')}</p>
          </div>
          {columns.map((col) => (
            <div key={col.title}>
              <p className="text-sm font-semibold tracking-wide text-brand-800 uppercase">
                {col.title}
              </p>
              <ul className="mt-3 space-y-1">
                {col.links.map((l) => (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      className="inline-flex min-h-10 items-center text-sm text-brand-900 hover:text-brand-700 hover:underline"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-brand-200">
          <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-brand-900">
            {t('site.footer.rights', { year: new Date().getFullYear() })}
          </p>
        </div>
      </div>
    </footer>
  );
}
