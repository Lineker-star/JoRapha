'use client';

import { useLocale, useTranslations } from 'next-intl';

import { Link, usePathname } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

export function LocaleSwitcher() {
  const t = useTranslations();
  const current = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={t('common.language')} className="flex gap-0.5 text-sm">
      {routing.locales.map((locale) => (
        <Link
          key={locale}
          href={pathname}
          locale={locale}
          aria-current={locale === current ? 'true' : undefined}
          // Phones show the short code (FR / EN) so the header fits at 360 px; screen readers always hear the name.
          aria-label={t(`locales.${locale}`)}
          className={
            locale === current
              ? 'rounded-lg bg-brand-200 px-2 py-2 font-semibold text-brand-950 sm:px-3'
              : 'rounded-lg px-2 py-2 text-ink-600 hover:bg-surface-muted sm:px-3'
          }
        >
          <span aria-hidden="true" className="sm:hidden">
            {locale.toUpperCase()}
          </span>
          <span aria-hidden="true" className="hidden sm:inline">
            {t(`locales.${locale}`)}
          </span>
        </Link>
      ))}
    </nav>
  );
}
