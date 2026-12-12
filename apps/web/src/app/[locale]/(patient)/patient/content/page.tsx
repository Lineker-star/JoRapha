import { contentPacksSchema, packBytes, usableItems } from '@jorapha/domain';
import { getFormatter, getTranslations } from 'next-intl/server';

import { MediaPlayer } from '@/components/content/MediaPlayer';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** Reviewed health information in four languages (Step 5.5, OFF-009), with version, expiry and download size. */
export default async function HealthInformationPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('content');
  const emergency = await getTranslations('scheduling');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('content_packs');
  const parsed = contentPacksSchema.safeParse(data);
  if (error || !parsed.success) throw new Error('could not read the content packs');
  const now = new Date().getTime();

  return (
    <>
      <PageHeader title={t('packs.title')} intro={t('packs.intro')} icon="globe" />
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        <p className="flex gap-2 rounded-xl bg-accent-50 p-4 text-sm font-medium text-accent-700">
          <Icon name="alert" className="h-5 w-5 shrink-0" />
          {emergency('book.emergency')}
        </p>
        {parsed.data.packs.length === 0 ? <EmptyState icon="file" title={t('packs.none')} /> : null}
        {parsed.data.packs.map((pack) => {
          const bytes = packBytes(pack);
          return (
            <section key={pack.id} aria-labelledby={pack.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 id={pack.id} className="text-lg font-semibold">
                    {t('packs.heading', { language: t(`locale.${pack.locale}`) })}
                  </h2>
                  <Badge tone="neutral">{pack.code}</Badge>
                </div>
                <p className="text-sm text-ink-600">
                  {t('packs.meta', {
                    version: pack.version,
                    date: format.dateTime(new Date(pack.expires_at), {
                      dateStyle: 'medium',
                      timeZone: TIME_ZONE,
                    }),
                  })}
                </p>
                {bytes > 0 ? (
                  <p className="text-sm text-ink-600">
                    {t('packs.size', {
                      size: format.number(bytes / 1_000_000, { maximumFractionDigits: 1 }),
                    })}
                  </p>
                ) : null}
                {pack.complete ? null : (
                  <p className="mt-2 text-sm font-medium text-amber-900">{t('packs.incomplete')}</p>
                )}
                <ul className="mt-4 space-y-5">
                  {usableItems(pack, parsed.data.checked_at, now).map((item) => (
                    <li key={item.id}>
                      <h3 className="font-semibold text-ink-900" lang={pack.locale}>
                        {item.title}
                      </h3>
                      <p className="text-sm text-ink-600">
                        {t('packs.approvedOn', {
                          date: format.dateTime(new Date(item.approved_on), {
                            dateStyle: 'medium',
                            timeZone: TIME_ZONE,
                          }),
                        })}
                      </p>
                      {item.path && item.kind !== 'text' ? (
                        <MediaPlayer
                          path={item.path}
                          kind={item.kind}
                          sha256={item.sha256}
                          fileName={`${item.code}-${pack.locale}-v${item.version}-${item.expires_at.slice(0, 10)}.${item.path.split('.').pop()}`}
                        />
                      ) : null}
                      {item.body ? (
                        <p className="mt-2 whitespace-pre-line text-ink-800" lang={pack.locale}>
                          {item.body}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          );
        })}
      </div>
    </>
  );
}
