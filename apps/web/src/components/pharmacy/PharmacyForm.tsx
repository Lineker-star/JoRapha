'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState, useRef } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass, type ButtonTone } from '@/components/ui/Button';
import type { PharmacyState } from '@/lib/pharmacy/actions';

/** A pharmacy action (Step 5.2). `idField` gets an id created once in the browser and kept for a retry (OFF-004). */
export function PharmacyForm({
  action,
  submitLabel,
  tone = 'primary',
  hidden = {},
  idField,
  doneMessage,
  className = 'space-y-3',
  children,
}: {
  action: (prev: PharmacyState, form: FormData) => Promise<PharmacyState>;
  submitLabel: string;
  tone?: ButtonTone;
  hidden?: Record<string, string>;
  idField?: string;
  doneMessage?: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('pharmacy');
  const current = useRef<string | null>(null);
  const [state, run, pending] = useActionState(
    async (prev: PharmacyState, form: FormData): Promise<PharmacyState> => {
      let result: PharmacyState;
      try {
        result = await action(prev, form);
      } catch {
        return { error: 'tryAgain' };
      }
      if (result.done || (result.error && result.error !== 'tryAgain')) current.current = null;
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
        const data = new FormData(event.currentTarget);
        if (idField) {
          current.current ??= crypto.randomUUID();
          data.set(idField, current.current);
        }
        startTransition(() => run(data));
      }}
    >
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
