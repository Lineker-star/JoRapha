'use client';

import { type ReactNode, startTransition, useActionState, useRef } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { useRouter } from '@/i18n/navigation';

import { buttonClass, type ButtonTone } from './Button';

export interface ActionState {
  error?: string;
  done?: boolean;
  /** Key of a message in `infos`, shown instead of `doneMessage`. */
  info?: string;
  /** The page to open after a success. */
  goTo?: string;
}

/**
 * A form for one server action. `errors` holds the translated message of every error key, `tryAgain` included.
 * `idField` names a hidden field that gets an id created once in the browser and kept for a retry (OFF-004); it is
 * renewed after a success or a final refusal.
 */
export function ActionForm({
  action,
  errors,
  submitLabel,
  tone = 'primary',
  hidden = {},
  idField,
  doneMessage,
  infos = {},
  className = 'space-y-3',
  children,
}: {
  action: (prev: ActionState, form: FormData) => Promise<ActionState>;
  errors: Record<string, string>;
  submitLabel: string;
  tone?: ButtonTone;
  hidden?: Record<string, string>;
  idField?: string;
  doneMessage?: string;
  infos?: Record<string, string>;
  className?: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  const id = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, run, pending] = useActionState(
    async (prev: ActionState, form: FormData): Promise<ActionState> => {
      let result: ActionState;
      try {
        result = await action(prev, form);
      } catch {
        // No answer (network lost): keep the same id so the retry is recognised.
        return { error: 'tryAgain' };
      }
      if (result.done || (result.error && result.error !== 'tryAgain')) id.current = null;
      if (result.done) formRef.current?.reset();
      if (result.goTo) router.push(result.goTo);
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
        const data = new FormData(event.currentTarget);
        if (idField) {
          id.current ??= crypto.randomUUID();
          data.set(idField, id.current);
        }
        startTransition(() => run(data));
      }}
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      {state.error ? (
        <FormMessage tone="error">{errors[state.error] ?? errors.tryAgain}</FormMessage>
      ) : null}
      {state.done && state.info && infos[state.info] ? (
        <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {infos[state.info]}
        </p>
      ) : state.done && doneMessage ? (
        <FormMessage tone="info">{doneMessage}</FormMessage>
      ) : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(tone)}>
        {submitLabel}
      </button>
    </form>
  );
}
