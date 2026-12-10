'use client';

import type { Locale } from '@jorapha/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { startTransition, useActionState } from 'react';

import { Field, FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/credentialing/buttonClass';
import { type BreakGlassState, reviewBreakGlass } from '@/lib/breakglass/actions';

export function BreakGlassReviewForm({ id }: { id: string }) {
  const t = useTranslations('breakGlass');
  const locale = useLocale() as Locale;
  const [state, run, pending] = useActionState<BreakGlassState, FormData>(reviewBreakGlass, {});
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        if (submitter?.value) data.set('outcome', submitter.value);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={id} />
      <Field label={t('note')} name="note" required minLength={3} maxLength={500} />
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      {state.done ? <FormMessage tone="info">{t('saved')}</FormMessage> : null}
      <div className="flex flex-wrap gap-3">
        <button type="submit" value="appropriate" disabled={pending} className={buttonClass()}>
          {t('appropriate')}
        </button>
        <button
          type="submit"
          value="needs_follow_up"
          disabled={pending}
          className={buttonClass('danger')}
        >
          {t('followUp')}
        </button>
      </div>
    </form>
  );
}
