'use client';

import { useFormatter, useTranslations } from 'next-intl';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import type { ClinicianCard } from '@/lib/scheduling/search';

import { Avatar } from './Avatar';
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
  /** With a time: that time is chosen too. */
  onChoose: (id: string, slotId?: string) => void;
}) {
  const t = useTranslations('scheduling');
  const tc = useTranslations('credentialing');
  const format = useFormatter();

  return (
    <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {cards.map((c) => {
        const name = c.name ?? t('book.clinician');
        return (
          <li
            key={c.id}
            className="flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-brand-100/70"
          >
            <div className="flex items-start gap-3">
              <Avatar name={c.name} />
              <div className="min-w-0">
                <h3 className="text-lg leading-snug font-extrabold break-words text-brand-950">
                  {name}
                </h3>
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
            <ul
              className="flex flex-wrap gap-x-4 gap-y-1.5"
              aria-label={t('book.search.cards.channels')}
            >
              {c.channels.map((ch) => (
                <li
                  key={ch}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-700"
                >
                  <Icon name={CHANNEL_ICON[ch]} className="h-4 w-4 text-brand-700" />
                  {t(`channel.${ch}`)}
                </li>
              ))}
            </ul>
            <div>
              <p className="text-sm font-bold text-ink-900">{t('book.search.cards.soon')}</p>
              <ul className="mt-2 grid grid-cols-3 gap-2">
                {c.soon.map((s) => {
                  const day = format.dateTime(new Date(s.starts_at), {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    timeZone: TIME_ZONE,
                  });
                  const time = format.dateTime(new Date(s.starts_at), {
                    timeStyle: 'short',
                    timeZone: TIME_ZONE,
                  });
                  return (
                    <li key={s.slot_id}>
                      <button
                        type="button"
                        onClick={() => onChoose(c.id, s.slot_id)}
                        aria-label={t('book.search.cards.pick', {
                          when:
                            c.facilities.length > 1
                              ? `${day}, ${time}, ${s.organization_name}`
                              : `${day}, ${time}`,
                          channel: t(`channel.${s.channel}`),
                          name,
                        })}
                        className="flex min-h-16 w-full flex-col items-center justify-center rounded-2xl bg-brand-50 px-1 text-center ring-1 ring-brand-200 transition hover:bg-brand-100 active:scale-[0.97]"
                      >
                        <span className="text-xs text-ink-700">{day}</span>
                        <span className="flex items-center gap-1 font-extrabold text-brand-950 tabular-nums">
                          <Icon
                            name={CHANNEL_ICON[s.channel]}
                            className="h-3.5 w-3.5 text-brand-700"
                          />
                          {time}
                        </span>
                        {/* Works in several places: say which one before the tap. */}
                        {c.facilities.length > 1 ? (
                          <span className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-ink-700">
                            {s.organization_name}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => onChoose(c.id)}
              aria-label={t('book.search.cards.seeFor', { name })}
              className={buttonClass('ghost', 'mt-auto w-full')}
            >
              {`${t('book.search.cards.see')} (${c.count})`}
              <Icon name="chevronRight" className="h-4 w-4" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
