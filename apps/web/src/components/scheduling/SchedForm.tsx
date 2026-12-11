'use client';

import type { Locale } from '@jorapha/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState, useRef } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass, type ButtonTone } from '@/components/ui/Button';
import type { SchedActionState } from '@/lib/scheduling/actions';

/** Errors that may mean the request never arrived: retry with the same ids (OFF-004). */
const RETRYABLE = new Set(['tryAgain', 'rateLimited']);

function newIds(names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, crypto.randomUUID()]));
}

/**
 * Form for a booking action. Ids listed in `ids` are created once in the browser and sent again unchanged on a
 * retry (OFF-004); they are renewed after a success so the next request is a new one.
 */
export function SchedForm({
  action,
  submitLabel,
  ids = [],
  tone = 'primary',
  doneMessage,
  className = 'space-y-4',
  hidden = {},
  children,
}: {
  action: (prev: SchedActionState, form: FormData) => Promise<SchedActionState>;
  submitLabel: string;
  ids?: readonly string[];
  tone?: ButtonTone;
  doneMessage?: string | undefined;
  className?: string;
  hidden?: Record<string, string>;
  children?: ReactNode;
}) {
  const t = useTranslations('scheduling');
  const locale = useLocale() as Locale;
  const current = useRef<Record<string, string> | null>(null);
  const [state, run, pending] = useActionState(
    async (prev: SchedActionState, form: FormData): Promise<SchedActionState> => {
      let result: SchedActionState;
      try {
        result = await action(prev, form);
      } catch {
        // No answer (network lost): keep the same ids so the retry is recognised.
        return { error: 'tryAgain' };
      }
      // A success or a final refusal from the database: the next attempt is a new request with new ids.
      if (result.done || (result.error && !RETRYABLE.has(result.error))) current.current = null;
      return result;
    },
    {},
  );

  return (
    <form
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        current.current ??= newIds(ids);
        const data = new FormData(event.currentTarget);
        for (const [name, value] of Object.entries(current.current)) data.set(name, value);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="locale" value={locale} />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      {state.done && doneMessage ? <FormMessage tone="info">{doneMessage}</FormMessage> : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(tone)}>
        {submitLabel}
      </button>
    </form>
  );
}
