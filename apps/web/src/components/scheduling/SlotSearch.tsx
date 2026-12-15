'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { buttonClass } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { matchesName } from '@/lib/scheduling/search';

import { type BookFor, BookingPanel, type SlotRow } from './BookingPanel';

const control =
  'block min-h-12 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-10 text-base focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';

/**
 * The name search and the results. What the patient types is matched here, in the browser, over the free times
 * already loaded: it has no form name, so it is never sent to the server, put in the page address or logged.
 */
export function SlotSearch({
  slots,
  bookFor,
  filtering,
  limited,
  limit,
  days,
}: {
  slots: SlotRow[];
  bookFor: BookFor[];
  /** Whether any filter in the address is set. */
  filtering: boolean;
  /** Whether find_slots hit its row limit. */
  limited: boolean;
  limit: number;
  days: number;
}) {
  const t = useTranslations('scheduling');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => slots.filter((s) => matchesName(s, query)), [slots, query]);
  const searching = filtering || query.trim().length >= 2;

  return (
    <div className="space-y-4">
      <div role="search">
        <label className="relative block">
          <span className="sr-only">{t('book.search.label')}</span>
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-3 h-5 w-5 -translate-y-1/2 text-ink-600"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('book.search.placeholder')}
            maxLength={80}
            autoComplete="off"
            aria-describedby="slot-search-hint"
            className={control}
          />
        </label>
        <p id="slot-search-hint" className="mt-1 text-xs text-ink-600">
          {t('book.search.hint')}
        </p>
      </div>

      <p className="text-sm font-semibold text-ink-900" role="status">
        {t('book.search.results', { n: shown.length })}
      </p>

      {shown.length === 0 ? (
        searching ? (
          <EmptyState
            icon="search"
            title={
              limited ? t('book.search.noMatchLimited', { n: limit }) : t('book.search.noMatch')
            }
            text={limited ? t('book.search.noMatchLimitedText') : t('book.search.noMatchText')}
            action={
              <Link
                href="/patient/book"
                className={buttonClass('secondary')}
                onClick={() => setQuery('')}
              >
                {t('book.search.clear')}
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon="calendar"
            title={days === 14 ? t('book.empty') : t('book.search.emptyDays', { n: days })}
            text={t('book.emptyText')}
            action={
              <Link href="/directory" className={buttonClass('secondary')}>
                {t('book.directory')}
              </Link>
            }
          />
        )
      ) : (
        <BookingPanel slots={shown} bookFor={bookFor} />
      )}
    </div>
  );
}
