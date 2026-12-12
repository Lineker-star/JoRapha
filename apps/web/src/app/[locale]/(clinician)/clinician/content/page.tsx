import { getTranslations } from 'next-intl/server';

import { AssetList } from '@/components/content/AssetList';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import type { AssetRow } from '@/lib/content/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Clinical review of health content (Step 5.5): the reviewer reads or listens to the whole item before approving. */
export default async function ContentReviewPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('content');
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('content_assets');
  const assets = error ? null : (data as AssetRow[]);
  const order = { draft: 0, approved: 1, retired: 2 };
  return (
    <>
      <PageHeader title={t('review.title')} intro={t('review.intro')} icon="check" />
      <div className="mx-auto max-w-4xl px-4 py-8">
        {assets === null ? (
          <EmptyState icon="lock" title={t('errors.notAllowed')} />
        ) : (
          <AssetList assets={assets.sort((a, b) => order[a.status] - order[b.status])} review />
        )}
      </div>
    </>
  );
}
