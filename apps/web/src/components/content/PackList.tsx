import { getFormatter, getTranslations } from 'next-intl/server';

import { ContentForm, inputClass } from '@/components/content/ContentForm';
import { Card } from '@/components/ui/Card';
import { retirePack } from '@/lib/content/actions';
import type { PackRow } from '@/lib/content/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/** Published packs, with those that miss an item until they are published again, and withdrawal of a whole pack. */
export async function PackList({ packs }: { packs: PackRow[] }) {
  const t = await getTranslations('content');
  const format = await getFormatter();
  if (packs.length === 0) return null;
  return (
    <section aria-labelledby="published" className="space-y-3">
      <h2 id="published" className="text-lg font-semibold">
        {t('published.title')}
      </h2>
      {packs.map((p) => (
        <Card key={p.id}>
          <h3 className="font-semibold text-ink-900">
            {t('published.meta', {
              code: p.code,
              language: t(`locale.${p.locale}`),
              version: p.version,
              date: format.dateTime(new Date(p.expires_at), {
                dateStyle: 'medium',
                timeZone: TIME_ZONE,
              }),
            })}
          </h3>
          <p
            className={
              p.live < p.total ? 'text-sm font-medium text-amber-900' : 'text-sm text-ink-600'
            }
          >
            {t(p.live < p.total ? 'published.incomplete' : 'published.complete', {
              live: p.live,
              total: p.total,
            })}
          </p>
          <details className="mt-2">
            <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-red-800">
              {t('published.retire')}
            </summary>
            <ContentForm
              action={retirePack}
              hidden={{ packId: p.id }}
              tone="danger"
              submitLabel={t('retire.submit')}
              doneMessage={t('retire.done')}
            >
              <label className="block text-sm font-semibold text-ink-900">
                {t('retire.reason')}
                <input
                  name="reason"
                  required
                  minLength={5}
                  maxLength={200}
                  className={inputClass}
                />
              </label>
            </ContentForm>
          </details>
        </Card>
      ))}
    </section>
  );
}
