'use client';

import { useTranslations } from 'next-intl';
import { startTransition, useActionState, useState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/ui/Button';
import { type RefundState, requestRefund } from '@/lib/billing/actions';

/** A facility admin refunds at most what is left. The refund id is kept for retries (OFF-004). */
export function RefundForm({ invoiceId, maxXaf }: { invoiceId: string; maxXaf: number }) {
  const t = useTranslations('billing');
  const [refundId] = useState(() => crypto.randomUUID());
  const [state, run, pending] = useActionState(
    async (prev: RefundState, form: FormData): Promise<RefundState> => {
      try {
        return await requestRefund(prev, form);
      } catch {
        return { error: 'tryAgain' };
      }
    },
    {},
  );
  if (state.done) return <FormMessage tone="info">{t('refund.sent')}</FormMessage>;
  const input =
    'mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700';
  return (
    <form
      className="grid gap-3 sm:grid-cols-[10rem_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="refundId" value={refundId} />
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <label className="text-sm font-medium text-ink-900">
        {t('refund.amount')}
        <input
          name="amount"
          type="number"
          min={1}
          max={maxXaf}
          step={1}
          defaultValue={maxXaf}
          required
          className={input}
        />
      </label>
      <label className="text-sm font-medium text-ink-900">
        {t('refund.reason')}
        <input name="reason" minLength={5} maxLength={300} required className={input} />
      </label>
      <button type="submit" className={buttonClass('secondary')} disabled={pending}>
        {t('refund.submit')}
      </button>
      {state.error ? (
        <div className="sm:col-span-3">
          <FormMessage tone="error">{t(`error.${state.error}`)}</FormMessage>
        </div>
      ) : null}
    </form>
  );
}
