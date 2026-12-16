'use client';

import { useFormatter, useTranslations } from 'next-intl';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import type { ClinicianCard } from '@/lib/scheduling/search';

import { CHANNEL_ICON } from './channelIcon';

/**
 * The clinicians who have free times, as cards. Each card only repeats what their free times say; choosing one
 * shows their times, where the price, its source and its date are given (RULE-08).
 */
export function ClinicianCards({
  cards,
  onChoose,
}: {
  cards: ClinicianCard[];
  onChoose: (id: string) => void;
}) {
  const t = useTranslations('scheduling');
  const tc = useTranslations('credentialing');
  const format = useFormatter();

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {cards.map((c) => {
        const name = c.name ?? t('book.clinician');
        return (
          <li
            key={c.id}
            className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"
              >
                <Icon name="stethoscope" className="h-6 w-6" />
              </span>
              <div className="min-w-0">
                <h3 className="font-semibold break-words text-ink-900">{name}</h3>
                {c.specialties.length > 0 ? (
                  <p className="text-sm text-ink-600">
                    {t('book.search.declared', {
                      specialty: c.specialties.map((s) => tc(`specialties.${s}`)).join(', '),
                    })}
                  </p>
                ) : null}
                <p className="text-sm break-words text-ink-600">
                  <span className="sr-only">{t('book.search.facility')} </span>
                  {c.facilities.join(' · ')}
                </p>
              </div>
            </div>
            <ul className="flex flex-wrap gap-2" aria-label={t('book.search.cards.channels')}>
              {c.channels.map((ch) => (
                <li
                  key={ch}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-ink-700"
                >
                  <Icon name={CHANNEL_ICON[ch]} className="h-4 w-4" />
                  {t(`channel.${ch}`)}
                </li>
              ))}
            </ul>
            <p className="text-sm text-ink-700">
              {t('book.search.cards.next', {
                when: format.dateTime(new Date(c.next), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: TIME_ZONE,
                }),
              })}
              <span className="block text-ink-600">{t('book.search.results', { n: c.count })}</span>
            </p>
            <button
              type="button"
              onClick={() => onChoose(c.id)}
              aria-label={t('book.search.cards.seeFor', { name })}
              className={buttonClass('primary', 'mt-auto w-full')}
            >
              {t('book.search.cards.see')}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
