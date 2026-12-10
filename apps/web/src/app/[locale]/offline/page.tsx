import { getTranslations } from 'next-intl/server';

import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

/** Shown by the service worker when a page cannot be reached. Same for everyone: no personal data. */
export default async function OfflinePage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('pwa');
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">{t('offline.title')}</h1>
      <p className="text-ink-600">{t('offline.text')}</p>
      <p className="text-ink-600">{t('offline.emergency')}</p>
    </div>
  );
}
