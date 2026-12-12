'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState, useRef } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass, type ButtonTone } from '@/components/ui/Button';
import type { LabState } from '@/lib/lab/actions';

/**
 * A laboratory action (Step 5.1). `idField` names a hidden field that gets an id created once in the browser and kept
 * for a retry (OFF-004), renewed after a success or a final refusal.
 */
export function LabForm({
  action,
  submitLabel,
  tone = 'primary',
  hidden = {},
  idField,
  doneMessage,
  className = 'space-y-3',
  children,
}: {
  action: (prev: LabState, form: FormData) => Promise<LabState>;
  submitLabel: string;
  tone?: ButtonTone;
  hidden?: Record<string, string>;
  idField?: string;
  doneMessage?: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('lab');
  const current = useRef<string | null>(null);
  const [state, run, pending] = useActionState(
    async (prev: LabState, form: FormData): Promise<LabState> => {
      let result: LabState;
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
