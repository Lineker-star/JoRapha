'use client';

import { useTranslations } from 'next-intl';
import { startTransition, useActionState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/ui/Button';
import { type IssueState, resolveIssue } from '@/lib/billing/actions';

/** Closes a reconciliation issue with what was done (audited). */
export function IssueForm({ issueId }: { issueId: string }) {
  const t = useTranslations('billing');
  const [state, run, pending] = useActionState(
    async (prev: IssueState, form: FormData): Promise<IssueState> => {
      try {
        return await resolveIssue(prev, form);
      } catch {
        return { error: 'tryAgain' };
      }
    },
    {},
  );
  if (state.done) return <FormMessage tone="info">{t('issues.resolved')}</FormMessage>;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="issueId" value={issueId} />
      <label className="grow text-sm font-medium text-ink-900">
        {t('issues.note')}
        <input
          name="note"
          minLength={5}
          maxLength={500}
          required
          className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700"
        />
      </label>
      <button type="submit" className={buttonClass('secondary')} disabled={pending}>
        {t('issues.resolve')}
      </button>
      {state.error ? <FormMessage tone="error">{t(`error.${state.error}`)}</FormMessage> : null}
    </form>
  );
}
