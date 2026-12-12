import { getTranslations } from 'next-intl/server';

import { stockMessage, type StockItem } from '@/lib/pharmacy/rules';

/**
 * One stock line, never a bare "in stock" (RULE-08): "In stock – updated 3 h ago by the pharmacy", or, older than the
 * freshness threshold, "Call to confirm" with the last known state and its age.
 */
export async function StockLine({ item }: { item: StockItem }) {
  const t = await getTranslations('pharmacy');
  const m = stockMessage(item);
  const age = t(`age.${m.age.unit}`, { count: m.age.count });
  const source = t(`source.${item.source}`);
  return m.key === 'stale' ? (
    <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <strong>{t('stock.callToConfirm')}</strong>
      {' — '}
      {t('stock.lastKnown', { band: t(`band.${m.band}`), age, source })}
      {item.phone ? (
        <>
          {' '}
          <a href={`tel:${item.phone}`} className="font-semibold underline">
            {item.phone}
          </a>
        </>
      ) : null}
    </p>
  ) : (
    <p className={`text-sm ${m.band === 'out' ? 'text-red-800' : 'text-ink-800'}`}>
      {t('stock.fresh', { band: t(`band.${m.band}`), age, source })}
      {item.price_xaf !== null ? ` · ${t('stock.price', { amount: item.price_xaf })}` : ''}
    </p>
  );
}
