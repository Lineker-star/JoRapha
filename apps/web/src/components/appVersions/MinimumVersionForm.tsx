'use client';

import { useTranslations } from 'next-intl';
import { startTransition, useActionState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/ui/Button';
import { type AppVersionState, setMinimumVersion } from '@/lib/appVersions/actions';

const fieldClass =
  'mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700';

/** Sets the oldest version of one app that may still be used, with a reason (audited). */
export function MinimumVersionForm({ app, current }: { app: 'patient' | 'chw'; current: string }) {
  const t = useTranslations('appVersions');
  const [state, run, pending] = useActionState(
    async (prev: AppVersionState, form: FormData): Promise<AppVersionState> => {
      try {
        return await setMinimumVersion(prev, form);
      } catch {
        return { error: 'tryAgain' };
      }
    },
    {},
  );
  return (
    <form
      className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        // Blocking every phone below a version is serious: asked once more before it is saved.
        if (!window.confirm(t('confirm', { version: String(data.get('minimumVersion') ?? '') })))
          return;
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="app" value={app} />
      <label className="text-sm font-medium text-ink-900">
        {t('minimum')}
        <input
          name="minimumVersion"
          defaultValue={current}
          required
          pattern="\d{1,4}\.\d{1,4}\.\d{1,4}"
          inputMode="decimal"
          className={fieldClass}
        />
      </label>
      <label className="text-sm font-medium text-ink-900">
        {t('reason')}
        <input name="reason" minLength={5} maxLength={300} required className={fieldClass} />
      </label>
      <button type="submit" className={buttonClass('primary')} disabled={pending}>
        {t('save')}
      </button>
      {state.done ? <FormMessage tone="info">{t('saved')}</FormMessage> : null}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
    </form>
  );
}
