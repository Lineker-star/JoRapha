'use client';

import { CONTENT_LOCALES } from '@jorapha/domain';
import { useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass, type ButtonTone } from '@/components/ui/Button';
import { addAsset, type ContentState } from '@/lib/content/actions';
import { lowBitrate, MEDIA_TYPES } from '@/lib/content/rules';
import { supabaseBrowser } from '@/lib/supabase/browser';

export const inputClass =
  'mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 focus-visible:ring-2 focus-visible:ring-brand-700';

/** One content action; the database decides and its refusal is shown in plain words. */
export function ContentForm({
  action,
  submitLabel,
  doneMessage,
  tone = 'primary',
  hidden = {},
  children,
}: {
  action: (prev: ContentState, form: FormData) => Promise<ContentState>;
  submitLabel: string;
  doneMessage: string;
  tone?: ButtonTone;
  hidden?: Record<string, string>;
  children: ReactNode;
}) {
  const t = useTranslations('content');
  const [state, run, pending] = useActionState(
    async (prev: ContentState, form: FormData): Promise<ContentState> => {
      try {
        return await action(prev, form);
      } catch {
        return { error: 'tryAgain' };
      }
    },
    {},
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        startTransition(() => run(data));
      }}
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      {state.done ? <FormMessage tone="info">{doneMessage}</FormMessage> : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(tone)}>
        {submitLabel}
      </button>
    </form>
  );
}

/** The browser reads the length; a file it cannot play is refused. */
function mediaSeconds(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const media = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio');
    const url = URL.createObjectURL(file);
    const end = (seconds: number) => {
      URL.revokeObjectURL(url);
      if (Number.isFinite(seconds) && seconds >= 1) resolve(Math.round(seconds));
      else reject(new Error('unreadable'));
    };
    media.onloadedmetadata = () => end(media.duration);
    media.onerror = () => end(Number.NaN);
    media.src = url;
  });
}

/**
 * A new draft: a text, or a low-bitrate recording with its transcript. The file goes straight to the private bucket
 * under a new name with its SHA-256, so a phone can later check that it received exactly the approved file.
 */
export function AssetForm() {
  const t = useTranslations('content');
  const [kind, setKind] = useState<'text' | 'audio' | 'video'>('text');
  const attempt = useRef({ content: '', id: '' });

  async function add(prev: ContentState, form: FormData): Promise<ContentState> {
    const file = form.get('file');
    form.delete('file');
    let sha256 = '';
    if (file instanceof File) {
      const digest = new Uint8Array(
        await crypto.subtle.digest('SHA-256', await file.arrayBuffer()),
      );
      sha256 = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Sending the same content again (a lost answer) keeps its id, so it is not saved twice.
    const content = JSON.stringify([...form, sha256]);
    if (attempt.current.content !== content) attempt.current = { content, id: crypto.randomUUID() };
    const assetId = attempt.current.id;
    form.set('assetId', assetId);
    if (kind !== 'text') {
      if (!(file instanceof File) || !file.type.startsWith(`${kind}/`)) return { error: 'invalid' };
      const type = file.type === 'audio/x-m4a' ? 'audio/mp4' : file.type; // some browsers' name for .m4a
      const extension = MEDIA_TYPES[type];
      if (!extension) return { error: 'invalid' };
      let seconds: number;
      try {
        seconds = await mediaSeconds(file);
      } catch {
        return { error: 'invalid' };
      }
      if (!lowBitrate(kind, file.size, seconds)) return { error: 'bitrate' };
      const path = `${assetId}.${extension}`;
      const { error } = await supabaseBrowser()
        .storage.from('content-assets')
        .upload(path, file, { contentType: type, upsert: false });
      // Already there: the first attempt of this same file arrived.
      if (error && !/exists|duplicate/i.test(error.message)) return { error: 'tryAgain' };
      form.set('path', path);
      form.set('seconds', String(seconds));
      form.set('sha256', sha256);
    }
    return addAsset(prev, form);
  }

  const label = 'block text-sm font-semibold text-ink-900';
  return (
    <ContentForm action={add} submitLabel={t('add.submit')} doneMessage={t('add.done')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          {t('code')}
          <input name="code" required pattern="[a-z0-9][a-z0-9_\-]{1,59}" className={inputClass} />
        </label>
        <label className={label}>
          {t('titleField')}
          <input name="title" required minLength={2} maxLength={200} className={inputClass} />
        </label>
        <label className={label}>
          {t('language')}
          <select name="locale" className={inputClass}>
            {CONTENT_LOCALES.map((l) => (
              <option key={l} value={l}>
                {t(`locale.${l}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {t('kindField')}
          <select
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            className={inputClass}
          >
            {(['text', 'audio', 'video'] as const).map((k) => (
              <option key={k} value={k}>
                {t(`kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {kind === 'text' ? null : (
        <label className={label}>
          {t('file')}
          <input
            type="file"
            name="file"
            required
            accept={[...Object.keys(MEDIA_TYPES), 'audio/x-m4a']
              .filter((m) => m.startsWith(kind))
              .join(',')}
            className={`${inputClass} py-2`}
          />
          <span className="block font-normal text-ink-600">{t('fileHelp')}</span>
        </label>
      )}
      <label className={label}>
        {kind === 'text' ? t('body') : t('transcript')}
        <textarea
          name="body"
          rows={5}
          maxLength={8000}
          required={kind === 'text'}
          className={`${inputClass} py-2`}
        />
      </label>
    </ContentForm>
  );
}
