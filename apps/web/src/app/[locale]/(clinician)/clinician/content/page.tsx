import { getTranslations } from 'next-intl/server';

import { AssetList } from '@/components/content/AssetList';
import { PackList } from '@/components/content/PackList';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import type { AssetRow, PackRow } from '@/lib/content/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Clinical review of health content (Step 5.5): the reviewer reads or listens to the whole item before approving. */
export default async function ContentReviewPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('content');
  const supabase = await createSupabaseServerClient();
  const [list, published] = await Promise.all([
    supabase.schema('api').rpc('content_assets'),
    supabase.schema('api').rpc('content_pack_overview'),
  ]);
  const refused = [list.error, published.error].find((e) => e);
  if (refused && refused.message !== 'NOT_ALLOWED') throw new Error('could not read the content');
  const assets = refused ? null : (list.data as AssetRow[]);
  const order = { draft: 0, approved: 1, retired: 2 };
  return (
    <>
      <PageHeader title={t('review.title')} intro={t('review.intro')} icon="check" />
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
        {assets === null ? (
          <EmptyState icon="lock" title={t('errors.notAllowed')} />
        ) : (
          <>
            <AssetList assets={assets.sort((a, b) => order[a.status] - order[b.status])} review />
            <PackList packs={published.data as PackRow[]} />
          </>
        )}
      </div>
    </>
  );
}
