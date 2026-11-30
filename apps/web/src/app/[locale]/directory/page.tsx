import { getTranslations } from 'next-intl/server';

import { DirectorySearch } from '@/components/directory/DirectorySearch';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

/** Public facility directory (Step 2.4): no account needed. List only; the map waits for a tile provider. */
export default async function DirectoryPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('directory');
  return (
    <section className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
      <p className="text-ink-600">{t('intro')}</p>
      <DirectorySearch />
    </section>
  );
}
