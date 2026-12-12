import { getFormatter, getTranslations } from 'next-intl/server';

import { FormMessage } from '@/components/auth/FormParts';
import { ApproveForm } from '@/components/content/ApproveForm';
import { ContentForm, inputClass } from '@/components/content/ContentForm';
import { MediaPlayer } from '@/components/content/MediaPlayer';
import { Badge, Card, EmptyState } from '@/components/ui/Card';
import { retireAsset } from '@/lib/content/actions';
import type { AssetRow } from '@/lib/content/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

const TONES = { draft: 'warning', approved: 'brand', retired: 'neutral' } as const;

/** Every version of every item, for the admin and the clinical reviewers. Only a reviewer can approve. */
export async function AssetList({ assets, review }: { assets: AssetRow[]; review: boolean }) {
  const t = await getTranslations('content');
  const format = await getFormatter();
  const now = new Date().getTime();
  const expired = (a: AssetRow) =>
    a.status === 'approved' && a.expires_at !== null && new Date(a.expires_at).getTime() <= now;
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
              <Badge tone={expired(a) ? 'danger' : TONES[a.status]}>
                {t(`status.${expired(a) ? 'expired' : a.status}`)}
              </Badge>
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
            {a.kind === 'text' ? null : (
              <p className="mt-2 text-sm text-ink-600">
                {t('length', { seconds: a.duration_seconds ?? 0 })}
                {a.body ? null : ` ${t('noTranscript')}`}
              </p>
            )}
            {a.withdrawal ? (
              <div className="mt-3">
                <FormMessage tone="error">
                  {t('withdrawal', {
                    language: t(`locale.${a.withdrawal.locale}`),
                    version: a.withdrawal.version,
                    reason: a.withdrawal.reason,
                  })}
                </FormMessage>
              </div>
            ) : null}
            {a.correction ? (
              <p className="mt-2 text-sm font-medium text-amber-900">
                {t('correction', {
                  language: t(`locale.${a.correction.locale}`),
                  version: a.correction.version,
                })}
              </p>
            ) : null}
            {a.withdrawal_reason ? (
              <p className="mt-2 text-sm text-ink-600">
                {t('withdrawnBecause', { reason: a.withdrawal_reason })}
              </p>
            ) : null}
            {review && a.status === 'draft' && a.replaces ? (
              <p className="mt-2 text-sm font-medium text-amber-900">
                {t('approve.replaces', { version: a.replaces })}
              </p>
            ) : null}
            {review && a.status === 'draft' && !a.mine ? (
              <ApproveForm
                assetId={a.id}
                language={t(`locale.${a.locale}`)}
                media={
                  a.path && a.kind !== 'text'
                    ? { path: a.path, kind: a.kind, sha256: a.sha256 }
                    : null
                }
              />
            ) : a.path && a.kind !== 'text' ? (
              <MediaPlayer path={a.path} kind={a.kind} sha256={a.sha256} />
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
