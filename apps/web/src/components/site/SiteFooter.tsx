import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';

/** One quiet line under the public pages: the menu already holds every link. Says that this is a pilot with test data. */
export async function SiteFooter() {
  const t = await getTranslations();
  return (
    <footer className="border-t border-brand-100 px-4 pt-5 pb-[calc(10rem+env(safe-area-inset-bottom))] text-xs text-ink-600 lg:pb-6 print:hidden">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-1">
        <span className="font-semibold text-brand-900">{t('site.footer.pilot')}</span>
        <Link href="/terms" className="inline-flex min-h-11 items-center hover:underline">
          {t('site.footer.terms')}
        </Link>
        <Link href="/privacy" className="inline-flex min-h-11 items-center hover:underline">
          {t('site.footer.privacy')}
        </Link>
        <span>{t('site.footer.positions')}</span>
        <span>{t('site.footer.rights', { year: new Date().getFullYear() })}</span>
      </div>
    </footer>
  );
}
