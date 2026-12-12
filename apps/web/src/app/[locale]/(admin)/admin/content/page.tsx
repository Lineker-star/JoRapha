import { CONTENT_LOCALES } from '@jorapha/domain';
import { getTranslations } from 'next-intl/server';

import { AssetList } from '@/components/content/AssetList';
import { AssetForm, ContentForm, inputClass } from '@/components/content/ContentForm';
import { PackList } from '@/components/content/PackList';
import { Card, PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { publishPack } from '@/lib/content/actions';
import type { AssetRow, PackRow } from '@/lib/content/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/**
 * Health content (Step 5.5): the admin adds drafts and publishes packs of approved items. A clinician who did not add
 * an item approves it on their own page. Texts and recordings come from clinical governance, never from AI.
 */
export default async function ContentPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('content');
  const supabase = await createSupabaseServerClient();
  const [list, published] = await Promise.all([
    supabase.schema('api').rpc('content_assets'),
    supabase.schema('api').rpc('content_pack_overview'),
  ]);
  if (list.error || published.error) throw new Error('could not read the content');
  const assets = list.data as AssetRow[];
  const now = new Date().getTime();
  const label = 'block text-sm font-semibold text-ink-900';

  return (
    <>
      <PageHeader title={t('admin.title')} intro={t('admin.intro')} icon="globe" />
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
        <Card>
          <h2 className="mb-3 text-lg font-semibold">{t('add.title')}</h2>
          <AssetForm />
        </Card>
        {CONTENT_LOCALES.map((l) => {
          const ready = assets.filter(
            (a) =>
              a.locale === l &&
              a.status === 'approved' &&
              a.expires_at !== null &&
              new Date(a.expires_at).getTime() > now,
          );
          if (ready.length === 0) return null;
          return (
            <Card key={l}>
              <h2 className="mb-3 text-lg font-semibold">
                {t('publish.title', { language: t(`locale.${l}`) })}
              </h2>
              <ContentForm
                action={publishPack}
                hidden={{ locale: l }}
                submitLabel={t('publish.submit')}
                doneMessage={t('publish.done')}
              >
                <label className={label}>
                  {t('code')}
                  <input
                    name="code"
                    required
                    pattern="[a-z0-9][a-z0-9_\-]{1,59}"
                    className={inputClass}
                  />
                </label>
                <fieldset>
                  <legend className={label}>{t('publish.items')}</legend>
                  {ready.map((a) => (
                    <label key={a.id} className="flex min-h-12 items-center gap-3">
                      <input type="checkbox" name="assets" value={a.id} className="h-5 w-5" />
                      <span>
                        {a.title}
                        <span className="block text-sm text-ink-600">
                          {t('meta', {
                            code: a.code,
                            language: t(`locale.${a.locale}`),
                            kind: t(`kind.${a.kind}`),
                            version: a.version,
                          })}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              </ContentForm>
            </Card>
          );
        })}
        <PackList packs={published.data as PackRow[]} />
        <section aria-labelledby="all" className="space-y-3">
          <h2 id="all" className="text-lg font-semibold">
            {t('all')}
          </h2>
          <AssetList assets={assets} review={false} />
        </section>
      </div>
    </>
  );
}
