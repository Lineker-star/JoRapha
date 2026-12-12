'use client';

import { paymentDisplay } from '@jorapha/domain';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { startTransition, useActionState, useState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/ui/Button';
import { useRouter } from '@/i18n/navigation';
import { getQuote, type PayState, startPayment } from '@/lib/billing/actions';
import type { PaymentRow, PayError, Quote } from '@/lib/billing/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/**
 * Paying ahead for an in-person visit (Step 5.4). The price is disclosed first (service, platform fee, provider fee,
 * each with its source), then the patient confirms on their phone. "Paid" appears only once the server has the
 * provider's confirmation (RULE-03): until then it says "waiting for confirmation".
 */
export function PayPanel({
  appointmentId,
  payment,
  canPay,
}: {
  appointmentId: string;
  payment: PaymentRow | null;
  canPay: boolean;
}) {
  const t = useTranslations('billing');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<PayError | null>(null);
  const [loading, setLoading] = useState(false);
  const [keys, setKeys] = useState<{ intentId: string; idempotencyKey: string } | null>(null);
  const [state, run, pending] = useActionState(
    async (prev: PayState, form: FormData): Promise<PayState> => {
      try {
        return await startPayment(prev, form);
      } catch {
        return { error: 'tryAgain' };
      }
    },
    {},
  );
  const xaf = (n: number) => t('amount', { amount: format.number(n) });
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });
  const shown =
    state.status === 'pending' && !payment
      ? 'pending'
      : paymentDisplay(payment?.status ?? null, payment?.payment_status ?? null);

  if (shown === 'paid' || shown === 'refunded' || shown === 'partiallyRefunded') {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-3 text-sm">
        <span className="font-semibold text-brand-800">{t(`status.${shown}`)}</span>
        {payment ? (
          <a
            href={`/${locale}/receipt/${payment.invoice_id}`}
            className={buttonClass('secondary')}
            download
          >
            {t('receipt.download')}
          </a>
        ) : null}
      </div>
    );
  }
  if (shown === 'pending') {
    return (
      <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm" role="status">
        <p className="font-semibold text-amber-900">{t('status.pending')}</p>
        <p className="text-amber-900">{t('pendingHelp')}</p>
        <button type="button" className={buttonClass('secondary')} onClick={() => router.refresh()}>
          {t('refresh')}
        </button>
      </div>
    );
  }
  if (!canPay) return null;

  if (!quote) {
    return (
      <div className="space-y-2">
        {shown === 'failed' ? <FormMessage tone="error">{t('status.failed')}</FormMessage> : null}
        {quoteError ? <FormMessage tone="error">{t(`error.${quoteError}`)}</FormMessage> : null}
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setQuoteError(null);
            void getQuote(crypto.randomUUID(), appointmentId)
              .then((r) => {
                if ('quote' in r) {
                  setQuote(r.quote);
                  setKeys({ intentId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID() });
                } else setQuoteError(r.error);
              })
              .catch(() => setQuoteError('tryAgain'))
              .finally(() => setLoading(false));
          }}
        >
          {t('payAhead')}
        </button>
        <p className="text-xs text-ink-600">{t('payAheadHelp')}</p>
      </div>
    );
  }

  return (
    <form
      className="space-y-3 rounded-xl border border-slate-200 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <h4 className="font-semibold text-ink-900">{t('quote.title')}</h4>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        <dt>{t('quote.service')}</dt>
        <dd className="text-right tabular-nums">{xaf(quote.service_xaf)}</dd>
        <dt>{t('quote.platformFee')}</dt>
        <dd className="text-right tabular-nums">{xaf(quote.platform_fee_xaf)}</dd>
        <dt>{t('quote.providerFee')}</dt>
        <dd className="text-right tabular-nums">{xaf(quote.provider_fee_xaf)}</dd>
        <dt className="font-semibold">{t('quote.total')}</dt>
        <dd className="text-right font-semibold tabular-nums">{xaf(quote.total_xaf)}</dd>
      </dl>
      <p className="text-xs text-ink-600">
        {t('quote.sources', {
          priceDate: when(quote.price_updated_at),
          fees: quote.fee_source,
          expires: when(quote.expires_at),
        })}
      </p>
      {quote.provider === 'sandbox' ? (
        <p className="rounded-lg bg-slate-100 p-2 text-xs text-ink-700">{t('sandbox')}</p>
      ) : null}
      <input type="hidden" name="quoteId" value={quote.quote_id} />
      <input type="hidden" name="appointmentId" value={appointmentId} />
      <input type="hidden" name="intentId" value={keys?.intentId ?? ''} />
      <input type="hidden" name="idempotencyKey" value={keys?.idempotencyKey ?? ''} />
      <label className="block text-sm font-medium text-ink-900">
        {t('phone')}
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700"
        />
      </label>
      {state.error ? <FormMessage tone="error">{t(`error.${state.error}`)}</FormMessage> : null}
      {state.status === 'failed' ? (
        <FormMessage tone="error">{t('status.failed')}</FormMessage>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={buttonClass('primary')} disabled={pending}>
          {t('pay', { amount: format.number(quote.total_xaf) })}
        </button>
        <button type="button" className={buttonClass('secondary')} onClick={() => setQuote(null)}>
          {t('cancel')}
        </button>
      </div>
    </form>
  );
}
