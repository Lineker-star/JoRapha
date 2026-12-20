'use client';

import type { Locale } from '@jorapha/i18n';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState, useRef } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass, type ButtonTone } from '@/components/credentialing/buttonClass';
import type { RegActionState } from '@/lib/registration/actions';

function newIds(names: readonly string[]): Record<string, string> {
  return Object.fromEntries(names.map((n) => [n, crypto.randomUUID()]));
}

/**
 * Form for a registration action. The ids listed in `ids` are created once in the browser (OFF-004) and sent again
 * unchanged on a retry, so the same request never creates a second record; they are renewed after a success so the
 * next request is a new one. Submitting through onSubmit keeps what the person typed when the action refuses.
 * A form that creates a record (it has `ids`) is cleared after a success: a second tap on the still-filled form
 * would otherwise create a second child, contact or request under new ids.
 */
export function RegForm({
  action,
  submitLabel,
  ids = [],
  tone = 'primary',
  doneMessage,
  className = 'space-y-4',
  children,
}: {
  action: (prev: RegActionState, form: FormData) => Promise<RegActionState>;
  submitLabel: string;
  ids?: readonly string[];
  tone?: ButtonTone;
  doneMessage?: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('registration');
  const locale = useLocale() as Locale;
  const current = useRef<Record<string, string> | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(
    async (prev: RegActionState, form: FormData): Promise<RegActionState> => {
      const result = await action(prev, form);
      if (result.done) {
        current.current = null; // the next request is a new one
        if (ids.length > 0) formRef.current?.reset();
      }
      return result;
    },
    {},
  );

  return (
    <form
      ref={formRef}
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
      {children}
      {state.error ? <FormMessage tone="error">{t(`errors.${state.error}`)}</FormMessage> : null}
      {state.done ? <FormMessage tone="info">{doneMessage ?? t('saved')}</FormMessage> : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(tone)}>
        {submitLabel}
      </button>
    </form>
  );
}
