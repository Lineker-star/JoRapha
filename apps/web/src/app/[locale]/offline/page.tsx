import { getTranslations } from 'next-intl/server';

import { EmptyState } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

/** Shown by the service worker when a page cannot be reached. Same for everyone: no personal data. */
export default async function OfflinePage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('pwa');
  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <EmptyState
        heading
        icon="offline"
        title={t('offline.title')}
        text={t('offline.text')}
        action={<p className="max-w-sm text-sm text-ink-600">{t('offline.emergency')}</p>}
      />
    </div>
  );
}
