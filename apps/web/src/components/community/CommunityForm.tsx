'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, startTransition, useActionState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass, type ButtonTone } from '@/components/ui/Button';
import type { CommunityState } from '@/lib/community/actions';

/** A supervisor or admin action (Step 4.3); the database decides and its refusal is shown in plain words. */
export function CommunityForm({
  action,
  submitLabel,
  tone = 'primary',
  hidden = {},
  doneMessage,
  className = 'space-y-3',
  children,
}: {
  action: (prev: CommunityState, form: FormData) => Promise<CommunityState>;
  submitLabel: string;
  tone?: ButtonTone;
  hidden?: Record<string, string>;
  doneMessage?: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('community');
  const [state, run, pending] = useActionState(
    async (prev: CommunityState, form: FormData): Promise<CommunityState> => {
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
      className={className}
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
      {state.done && doneMessage ? <FormMessage tone="info">{doneMessage}</FormMessage> : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={buttonClass(tone)}>
        {submitLabel}
      </button>
    </form>
  );
}
