'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';

import { buttonClass } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import {
  cliniciansOf,
  matchesName,
  matchesSpecialty,
  type Specialty,
  specialtiesOf,
} from '@/lib/scheduling/search';

import { type BookFor, BookingPanel, type SlotRow } from './BookingPanel';
import { ClinicianCards } from './ClinicianCards';
import { Avatar } from './Avatar';

const control =
  'block min-h-14 w-full rounded-2xl border border-brand-200 bg-white pr-4 pl-12 text-base shadow-card focus:border-brand-600 focus:ring-2 focus:ring-brand-200 focus:outline-none';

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
  byPrice,
}: {
  slots: SlotRow[];
  bookFor: BookFor[];
  /** Whether any filter in the address is set. */
  filtering: boolean;
  /** Whether find_slots hit its row limit. */
  limited: boolean;
  limit: number;
  days: number;
  /** Lowest price first: only the times carry a price, so they are shown first. */
  byPrice: boolean;
}) {
  const t = useTranslations('scheduling');
  const tc = useTranslations('credentialing');
  const [query, setQuery] = useState('');
  // Kept in the browser only, like the name search: a specialty can hint at the patient's health.
  const [chosen, setSpecialty] = useState<Specialty | null>(null);
  const specialties = useMemo(() => specialtiesOf(slots), [slots]);
  // Never filter by a specialty that has no chip on screen: the filter would be hidden.
  const specialty = chosen !== null && specialties.includes(chosen) ? chosen : null;
  const matched = useMemo(
    () => slots.filter((s) => matchesName(s, query) && matchesSpecialty(s, specialty)),
    [slots, query, specialty],
  );
  const cards = useMemo(() => cliniciansOf(matched), [matched]);
  // The clinician chosen from a card, also browser-only. Ignored once no card shows them, so it is never hidden.
  const [view, setView] = useState<'times' | 'clinicians'>(byPrice ? 'times' : 'clinicians');
  const [picked, setPicked] = useState<string | null>(null);
  // A time chosen on a clinician's card: already chosen when their times open.
  const [slot, setSlot] = useState<string | null>(null);
  const clinician = cards.find((c) => c.id === picked) ?? null;
  const shown = useMemo(
    () => (clinician ? matched.filter((s) => s.practitioner_id === clinician.id) : matched),
    [matched, clinician],
  );
  const searching =
    filtering || query.trim().length >= 2 || specialty !== null || clinician !== null;
  const banner = useRef<HTMLHeadingElement>(null);
  const [moveFocus, setMoveFocus] = useState(false);
  useEffect(() => {
    if (moveFocus && banner.current) {
      banner.current.focus();
      setMoveFocus(false);
    }
  }, [moveFocus]);
  const chip = (on: boolean) =>
    `inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition ${
      on
        ? 'bg-brand-400 text-brand-950'
        : 'bg-white text-ink-700 ring-1 ring-brand-100 hover:bg-brand-50 hover:ring-brand-300'
    }`;

  return (
    <div className="space-y-4">
      <div role="search">
        <label className="relative block">
          <span className="sr-only">{t('book.search.label')}</span>
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 text-brand-700 -translate-y-1/2"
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

      {specialties.length > 0 ? (
        <div role="group" aria-label={t('book.search.specialty')}>
          <p className="text-sm font-semibold text-ink-900">{t('book.search.specialty')}</p>
          <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            <button
              type="button"
              aria-pressed={specialty === null}
              onClick={() => setSpecialty(null)}
              className={chip(specialty === null)}
            >
              {t('book.search.allSpecialties')}
            </button>
            {specialties.map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={specialty === code}
                onClick={() => setSpecialty(code)}
                className={chip(specialty === code)}
              >
                {tc(`specialties.${code}`)}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink-600">{t('book.search.declaredNote')}</p>
          {specialty !== null ? (
            <p className="mt-1 text-xs text-ink-600">{t('book.search.specialtyHint')}</p>
          ) : null}
        </div>
      ) : null}

      {slots.length > 0 ? (
        <div
          role="group"
          aria-label={t('book.search.view')}
          className="grid grid-cols-2 rounded-2xl bg-brand-100 p-1 sm:inline-grid"
        >
          {(['clinicians', 'times'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition ${
                view === v
                  ? 'bg-white text-brand-950 shadow-sm'
                  : 'text-brand-900 hover:bg-brand-50/60'
              }`}
            >
              <Icon name={v === 'times' ? 'calendar' : 'users'} className="h-4 w-4" />
              {t(`book.search.views.${v}`)}
            </button>
          ))}
        </div>
      ) : null}

      {view === 'times' && clinician ? (
        <div className="flex flex-wrap items-center gap-3 rounded-3xl bg-white p-4 shadow-card ring-1 ring-brand-100/70">
          <Avatar name={clinician.name} className="h-12 w-12 text-base" />
          <h2
            ref={banner}
            tabIndex={-1}
            className="min-w-0 flex-1 font-extrabold break-words text-brand-950"
          >
            {t('book.search.cards.only', { name: clinician.name ?? t('book.clinician') })}
          </h2>
          <button
            type="button"
            onClick={() => {
              setPicked(null);
              setSlot(null);
              setView('clinicians');
            }}
            className={buttonClass('secondary')}
          >
            {t('book.search.cards.all')}
          </button>
        </div>
      ) : null}

      <p className="text-sm font-semibold text-ink-900" role="status">
        {view === 'clinicians'
          ? t('book.search.cards.count', { n: cards.length })
          : t('book.search.results', { n: shown.length })}
      </p>

      {view === 'clinicians' && cards.length > 0 ? (
        <>
          <p className="flex gap-2 rounded-2xl bg-accent-50 p-4 text-sm font-medium text-accent-700">
            <Icon name="alert" className="h-5 w-5 shrink-0" />
            {t('book.emergency')}
          </p>
          {byPrice ? <p className="text-sm text-ink-600">{t('book.search.cards.order')}</p> : null}
          <ClinicianCards
            cards={cards}
            onChoose={(id, slotId) => {
              setPicked(id);
              setSlot(slotId ?? null);
              setView('times');
              // With a time chosen, its details take the focus instead (BookingPanel).
              setMoveFocus(slotId === undefined);
            }}
          />
        </>
      ) : shown.length === 0 ? (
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
                onClick={() => {
                  setQuery('');
                  setSpecialty(null);
                  setPicked(null);
                }}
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
        <BookingPanel
          // Another clinician or another time from a card starts a new choice.
          key={`${clinician?.id ?? ''}:${slot ?? ''}`}
          slots={shown}
          bookFor={bookFor}
          initial={clinician ? slot : null}
        />
      )}
    </div>
  );
}
