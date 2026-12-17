import { emergencyNotice } from '@jorapha/i18n';
import { getTranslations } from 'next-intl/server';

import { DirectorySearch } from '@/components/directory/DirectorySearch';
import { PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

/** Public facility directory (Step 2.4): no account needed. List only; the map waits for a tile provider. */
export default async function DirectoryPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const notice = emergencyNotice(locale);
  const t = await getTranslations('directory');
  return (
    <>
      <PageHeader
        image="/images/photos/corridor.webp"
        title={t('title')}
        intro={t('intro')}
        icon="mapPin"
      />
      <section className="mx-auto max-w-6xl space-y-6 px-4 py-5">
        {/* Approved text only, exactly as written (packages/i18n/content/README.md). */}
        {notice ? (
          <p
            role="note"
            className="whitespace-pre-line rounded-2xl border-2 border-red-700 bg-red-50 p-4 font-medium text-red-900"
          >
            {notice}
          </p>
        ) : null}
        <DirectorySearch />
      </section>
    </>
  );
}
