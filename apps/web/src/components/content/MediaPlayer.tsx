'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/ui/Button';
import { supabaseBrowser } from '@/lib/supabase/browser';

/**
 * Loads a recording only when asked (data costs money), checks it against the approved checksum when there is one,
 * then plays it and offers it as a file. A file that does not match is never played.
 */
export function MediaPlayer({
  path,
  kind,
  sha256 = null,
  fileName,
  onReady,
}: {
  path: string;
  kind: 'audio' | 'video';
  sha256?: string | null;
  fileName?: string;
  onReady?: () => void;
}) {
  const t = useTranslations('content');
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed' | 'damaged'>('idle');
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);

  async function load() {
    setState('loading');
    try {
      const { data, error } = await supabaseBrowser().storage.from('content-assets').download(path);
      if (error || !data) return setState('failed');
      if (sha256) {
        const digest = new Uint8Array(
          await crypto.subtle.digest('SHA-256', await data.arrayBuffer()),
        );
        const hex = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
        if (hex !== sha256) return setState('damaged');
      }
      setUrl(URL.createObjectURL(data));
      setState('idle');
      onReady?.();
    } catch {
      setState('failed');
    }
  }

  if (url) {
    return (
      <div className="mt-3 space-y-2">
        {kind === 'audio' ? (
          <audio controls src={url} className="w-full" />
        ) : (
          <video controls src={url} className="w-full rounded-xl" />
        )}
        {fileName ? (
          <>
            <a href={url} download={fileName} className={buttonClass('secondary')}>
              {t('packs.save')}
            </a>
            <p className="text-sm text-ink-600">{t('packs.saveHelp')}</p>
          </>
        ) : null}
      </div>
    );
  }
  return (
    <div className="mt-3 space-y-2">
      {state === 'failed' || state === 'damaged' ? (
        <FormMessage tone="error">{t(`packs.${state}`)}</FormMessage>
      ) : null}
      <button
        type="button"
        onClick={() => void load()}
        disabled={state === 'loading'}
        aria-busy={state === 'loading'}
        className={buttonClass('secondary')}
      >
        {t(`packs.load.${kind}`)}
      </button>
    </div>
  );
}
