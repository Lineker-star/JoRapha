import { getTranslations } from 'next-intl/server';

import { AccountLink } from '@/components/auth/AccountLink';
import { LocaleSwitcher } from '@/components/LocaleSwitcher';
import { Icon } from '@/components/ui/Icon';
import { LogoMark } from '@/components/ui/Logo';
import { Link } from '@/i18n/navigation';

const NAV = [
  { href: '/directory', key: 'facilities', icon: 'mapPin' },
  { href: '/apply', key: 'professionals', icon: 'stethoscope' },
] as const;

/**
 * Sticky site header, a floating pill over the page. Phones: logo, account, language and a small menu; wider screens
 * show the links inline.
 */
export async function SiteHeader() {
  const t = await getTranslations();
  return (
    <header className="sticky top-0 z-30 px-2 pt-2 sm:px-4 sm:pt-3 print:hidden">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-1 rounded-full border border-slate-200/70 bg-white/85 pr-2 pl-3 shadow-card backdrop-blur-md sm:pl-4">
        <Link href="/" className="flex shrink-0 items-center gap-2 rounded-lg py-1 pr-1">
          <LogoMark />
          <span className="sr-only text-lg font-bold tracking-tight text-ink-900 min-[420px]:not-sr-only">
            {t('common.appName')}
          </span>
        </Link>
        <nav aria-label={t('nav.label')} className="hidden flex-1 items-center gap-1 pl-6 md:flex">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-full px-4 py-2 text-sm font-medium text-ink-700 hover:bg-brand-50 hover:text-brand-800"
            >
              {t(`site.nav.${item.key}`)}
            </Link>
          ))}
        </nav>
        <div className="flex min-w-0 items-center gap-0.5 sm:gap-1">
          <AccountLink />
          <LocaleSwitcher />
          <details className="group relative md:hidden">
            <summary
              className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full text-ink-700 hover:bg-surface-muted [&::-webkit-details-marker]:hidden"
              aria-label={t('site.nav.openMenu')}
            >
              <Icon name="menu" className="h-6 w-6 group-open:hidden" />
              <Icon name="x" className="hidden h-6 w-6 group-open:block" />
            </summary>
            <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-lift">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="flex min-h-12 items-center gap-3 rounded-xl px-3 font-medium text-ink-900 hover:bg-brand-50"
                >
                  <Icon name={item.icon} className="h-5 w-5 text-brand-700" />
                  {t(`site.nav.${item.key}`)}
                </Link>
              ))}
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
