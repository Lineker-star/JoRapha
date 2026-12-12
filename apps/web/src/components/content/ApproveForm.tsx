'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ContentForm, inputClass } from '@/components/content/ContentForm';
import { MediaPlayer } from '@/components/content/MediaPlayer';
import { approveAsset } from '@/lib/content/actions';

/** Approval by the clinical reviewer. A recording must first load here and match its checksum. */
export function ApproveForm({
  assetId,
  language,
  media,
}: {
  assetId: string;
  language: string;
  media: { path: string; kind: 'audio' | 'video'; sha256: string | null } | null;
}) {
  const t = useTranslations('content');
  const [ready, setReady] = useState(media === null);
  const label = 'text-sm font-semibold text-ink-900';
  return (
    <div>
      {media ? <MediaPlayer {...media} onReady={() => setReady(true)} /> : null}
      <div className="mt-4 border-t border-slate-200 pt-4">
        {ready ? (
          <ContentForm
            action={approveAsset}
            hidden={{ assetId }}
            submitLabel={t('approve.submit')}
            doneMessage={t('approve.done')}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={label}>
                {t('approve.reference')}
                <input
                  name="reference"
                  required
                  minLength={3}
                  maxLength={300}
                  className={inputClass}
                />
              </label>
              <label className={label}>
                {t('approve.expires')}
                <input type="date" name="expires" required className={inputClass} />
              </label>
            </div>
            <label className="flex min-h-12 items-center gap-3">
              <input
                type="checkbox"
                name="confirmed"
                value="yes"
                required
                className="h-5 w-5 shrink-0"
              />
              {t('approve.confirm', { language })}
            </label>
          </ContentForm>
        ) : (
          <p className="text-sm text-ink-600">{t('approve.listenFirst')}</p>
        )}
      </div>
    </div>
  );
}
