'use client';

import {
  type Day,
  DAYS,
  distanceLabel,
  type FacilityType,
  hoursAreOld,
  type ListedFacility,
  SERVICE_TYPES,
  type ServiceType,
} from '@jorapha/domain';
import { useFormatter, useTranslations } from 'next-intl';

import { buttonClass } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';

/** The kind of place is told apart by its icon and words; the colour only helps. */
const TYPE: Record<FacilityType, { icon: IconName; tone: string }> = {
  hospital: { icon: 'building', tone: 'bg-brand-400 text-brand-950' },
  health_centre: { icon: 'heart', tone: 'bg-brand-200 text-brand-950' },
  clinic: { icon: 'stethoscope', tone: 'bg-brand-100 text-brand-800' },
  laboratory: { icon: 'flask', tone: 'bg-gold-100 text-gold-700' },
  pharmacy: { icon: 'pill', tone: 'bg-gold-400 text-brand-950' },
};

export const SERVICE_ICON: Record<ServiceType, IconName> = {
  general_consultation: 'stethoscope',
  maternity: 'heart',
  vaccination: 'shield',
  laboratory: 'flask',
  pharmacy: 'pill',
  other: 'plus',
};

/** The day of the week in Cameroon, where every facility is. */
const dayOf = (now: number): Day =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Africa/Douala' })
    .format(now)
    .toLowerCase() as Day;

/**
 * One facility: what it is, how far, what it offers, and the two things people do next (call, go). Hours are never
 * turned into "open now": they are what was declared, with their source and date (RULE-08).
 */
export function FacilityCard({
  facility,
  from,
  errorKm,
  now,
}: {
  facility: ListedFacility;
  from: string;
  errorKm: number;
  now: number;
}) {
  const t = useTranslations('directory');
  const format = useFormatter();
  const day = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium' });
  const services = SERVICE_TYPES.filter((s) => facility.services.includes(s));
  const { hours, name } = facility;
  const distance = distanceLabel(facility.distance_km, errorKm);
  const type = TYPE[facility.facility_type];
  const today = dayOf(now);
  const old = facility.hours_updated_at !== null && hoursAreOld(facility.hours_updated_at, now);
  const hoursOf = (d: Day) =>
    hours === null || hours === 'unavailable' || hours[d] === undefined
      ? t('notGiven')
      : (hours[d] ?? t('closed'));

  return (
    <li className="flex flex-col rounded-3xl bg-white p-5 shadow-card ring-1 ring-brand-100/70">
      <div className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${type.tone}`}
        >
          <Icon name={type.icon} className="h-7 w-7" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-brand-700">
            {t(`types.${facility.facility_type}`)}
          </p>
          <h2 className="text-lg leading-snug font-extrabold break-words text-brand-950">{name}</h2>
          <p className="mt-0.5 text-sm break-words text-ink-600">
            {[facility.address, facility.town, facility.region].filter(Boolean).join(', ')}
          </p>
        </div>
      </div>

      <p className="mt-3 flex items-start gap-2 text-sm text-ink-700">
        <Icon name="mapPin" className="mt-0.5 h-4 w-4 shrink-0 text-brand-700" />
        {distance.kind === 'under'
          ? t('web.near', { km: distance.km, from })
          : t('web.distance', { km: distance.km, error: distance.error, from })}
      </p>

      {services.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {services.map((s) => (
            <li
              key={s}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-900"
            >
              <Icon name={SERVICE_ICON[s]} className="h-3.5 w-3.5" />
              {t(`services.${s}`)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-ink-600">{t('noServices')}</p>
      )}

      <div className="mt-3 text-sm">
        {hours === 'unavailable' ? (
          <p className="text-ink-600">{t('hoursUnavailable')}</p>
        ) : hours && facility.hours_updated_at && facility.hours_source ? (
          <details className="group rounded-2xl bg-surface-subtle px-4">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-2 font-semibold text-ink-900 [&::-webkit-details-marker]:hidden">
              <Icon name="clock" className="h-4 w-4 shrink-0 text-brand-700" />
              <span className="min-w-0 flex-1">
                {old ? t('hours') : t('web.todayListed', { hours: hoursOf(today) })}
                {old ? (
                  <span className="block font-normal text-amber-900">{t('hoursOld')}</span>
                ) : null}
                {/* Always in view with the hours themselves (RULE-08). */}
                <span className="mt-0.5 block text-xs font-normal text-ink-600">
                  {t('web.hoursUpdated', {
                    date: day(facility.hours_updated_at),
                    source: t(`sources.${facility.hours_source}`),
                  })}
                </span>
              </span>
              <Icon
                name="chevronRight"
                className="h-4 w-4 shrink-0 text-ink-600 transition group-open:rotate-90"
              />
            </summary>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-brand-100 py-3">
              {DAYS.map((d) => (
                <div key={d} className={`contents ${d === today ? 'font-bold' : ''}`}>
                  <dt>{t(`days.${d}`)}</dt>
                  <dd className="text-right tabular-nums">{hoursOf(d)}</dd>
                </div>
              ))}
            </dl>
          </details>
        ) : (
          <p className="text-ink-600">{t('noHours')}</p>
        )}
      </div>

      <p className="mt-3 mb-4 flex items-start gap-2 text-xs text-ink-600">
        <Icon name="badgeCheck" className="mt-px h-4 w-4 shrink-0 text-brand-700" />
        {t('web.lastVerified', {
          date: day(facility.last_verified_at),
          source: t(`sources.${facility.last_verified_source}`),
        })}
      </p>

      <div className="mt-auto flex flex-wrap items-center gap-2">
        {facility.phone ? (
          <a
            href={`tel:${facility.phone}`}
            aria-label={`${t('web.callName', { name })}, ${facility.phone}`}
            className={buttonClass('primary', 'flex-1 !px-4 whitespace-nowrap')}
          >
            <Icon name="phone" className="h-5 w-5" />
            {t('web.call')}
          </a>
        ) : null}
        {facility.lat !== undefined && facility.lng !== undefined ? (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${facility.lat},${facility.lng}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('web.directionsName', { name })}
            className={buttonClass('secondary', 'flex-1 !px-4 whitespace-nowrap')}
          >
            <Icon name="mapPin" className="h-5 w-5" />
            {t('web.directions')}
          </a>
        ) : null}
        <p className="w-full text-center text-sm text-ink-600">{facility.phone ?? t('noPhone')}</p>
      </div>
    </li>
  );
}
