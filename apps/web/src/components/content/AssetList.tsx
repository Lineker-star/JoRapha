import { getFormatter, getTranslations } from 'next-intl/server';

import { ContentForm, inputClass } from '@/components/content/ContentForm';
import { MediaPlayer } from '@/components/content/MediaPlayer';
import { Badge, Card, EmptyState } from '@/components/ui/Card';
import { approveAsset, retireAsset } from '@/lib/content/actions';
import type { AssetRow } from '@/lib/content/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

const TONES = { draft: 'warning', approved: 'brand', retired: 'neutral' } as const;

/** Every version of every item, for the admin and the clinical reviewers. Only a reviewer can approve. */
export async function AssetList({ assets, review }: { assets: AssetRow[]; review: boolean }) {
  const t = await getTranslations('content');
  const format = await getFormatter();
  if (assets.length === 0) return <EmptyState icon="file" title={t('none')} />;
  return (
    <ul className="space-y-3">
      {assets.map((a) => (
        <li key={a.id}>
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-ink-900" lang={a.locale}>
                  {a.title}
                </h3>
                <p className="text-sm text-ink-600">
                  {t('meta', {
                    code: a.code,
                    language: t(`locale.${a.locale}`),
                    kind: t(`kind.${a.kind}`),
                    version: a.version,
                  })}
                </p>
              </div>
              <Badge tone={TONES[a.status]}>{t(`status.${a.status}`)}</Badge>
            </div>
            {a.status === 'approved' && a.expires_at ? (
              <p className="mt-1 text-sm text-ink-600">
                {t('approvedUntil', {
                  date: format.dateTime(new Date(a.expires_at), {
                    dateStyle: 'medium',
                    timeZone: TIME_ZONE,
                  }),
                  reference: a.approval_reference ?? '',
                })}
              </p>
            ) : null}
            {a.body ? (
              <p className="mt-3 whitespace-pre-line text-ink-800" lang={a.locale}>
                {a.body}
              </p>
            ) : null}
            {a.path && a.kind !== 'text' ? <MediaPlayer path={a.path} kind={a.kind} /> : null}
            {review && a.status === 'draft' && !a.mine ? (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <ContentForm
                  action={approveAsset}
                  hidden={{ assetId: a.id }}
                  submitLabel={t('approve.submit')}
                  doneMessage={t('approve.done')}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm font-semibold text-ink-900">
                      {t('approve.reference')}
                      <input
                        name="reference"
                        required
                        minLength={3}
                        maxLength={300}
                        className={inputClass}
                      />
                    </label>
                    <label className="text-sm font-semibold text-ink-900">
                      {t('approve.expires')}
                      <input type="date" name="expires" required className={inputClass} />
                    </label>
                  </div>
                </ContentForm>
              </div>
            ) : null}
            {a.status === 'retired' ? null : (
              <details className="mt-3">
                <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold text-red-800">
                  {t('retire.title')}
                </summary>
                <ContentForm
                  action={retireAsset}
                  hidden={{ assetId: a.id }}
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
            )}
          </Card>
        </li>
      ))}
    </ul>
  );
}
