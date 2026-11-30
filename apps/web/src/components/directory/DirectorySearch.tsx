'use client';

import {
  coarse,
  DAYS,
  type ListedFacility,
  type Position,
  SEARCH_RADIUS_KM,
  SERVICE_TYPES,
  type TownId,
  TOWNS,
} from '@jorapha/domain';
import { useFormatter, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/credentialing/buttonClass';
import { SelectField } from '@/components/credentialing/parts';
import { type DirectoryResult, searchFacilities } from '@/lib/directory/actions';

/** Asks the browser for an approximate position; null when refused or unavailable. */
function approximatePosition(): Promise<Position | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve(coarse({ lat: coords.latitude, lng: coords.longitude })),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 600_000 },
    );
  });
}

function FacilityCard({ facility }: { facility: ListedFacility }) {
  const t = useTranslations('directory');
  const format = useFormatter();
  const day = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium' });
  const services = SERVICE_TYPES.filter((s) => facility.services.includes(s));
  const { hours } = facility;
  return (
    <li className="space-y-2 rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="text-lg font-semibold">{facility.name}</h2>
        <p className="text-ink-600">{t('web.distance', { km: facility.distance_km })}</p>
      </div>
      <p>{t(`types.${facility.facility_type}`)}</p>
      <p className="text-ink-600">
        {[facility.address, facility.town, facility.region].filter(Boolean).join(', ')}
      </p>
      <p>
        {services.length > 0 ? services.map((s) => t(`services.${s}`)).join(', ') : t('noServices')}
      </p>
      {facility.phone ? (
        <a
          href={`tel:${facility.phone}`}
          className="inline-flex min-h-12 items-center font-medium text-brand-700 underline"
        >
          {facility.phone}
        </a>
      ) : (
        <p className="text-ink-600">{t('noPhone')}</p>
      )}
      {hours && facility.hours_updated_at ? (
        <details>
          <summary className="min-h-12 cursor-pointer py-3 font-medium">{t('hours')}</summary>
          <dl className="grid grid-cols-2 gap-1 text-sm">
            {DAYS.map((d) => (
              <div key={d} className="contents">
                <dt>{t(`days.${d}`)}</dt>
                <dd>{hours[d] === undefined ? t('notGiven') : (hours[d] ?? t('closed'))}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-sm text-ink-600">
            {t('web.hoursUpdated', { date: day(facility.hours_updated_at) })}
          </p>
        </details>
      ) : (
        <p className="text-ink-600">{t('noHours')}</p>
      )}
      <p className="text-sm text-ink-600">
        {t('web.lastVerified', { date: day(facility.last_verified_at) })}
      </p>
    </li>
  );
}

/**
 * Facility search: choose a town, or share an approximate position after reading what happens to it. The browser
 * is asked for a position only after the person presses the button in the explanation.
 */
export function DirectorySearch() {
  const t = useTranslations('directory');
  const [town, setTown] = useState<TownId | ''>('');
  const [service, setService] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [result, setResult] = useState<DirectoryResult | null>(null);
  // Only the latest search may show its answer.
  const attempt = useRef(0);

  async function search(where: () => Promise<Position | null> | Position) {
    const current = ++attempt.current;
    setBusy(true);
    setResult(null);
    setLocationFailed(false);
    const position = await where();
    let answer: DirectoryResult | null = null;
    if (position) {
      try {
        answer = await searchFacilities({ ...position, service: service || null });
      } catch {
        answer = { failed: true };
      }
    }
    if (current !== attempt.current) return;
    setBusy(false);
    setLocationFailed(!position);
    setResult(answer);
  }

  const chosen = TOWNS.find((x) => x.id === town);
  // Results always belong to the current choices.
  const reset = () => {
    attempt.current++;
    setBusy(false);
    setResult(null);
  };

  return (
    <div className="space-y-6">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (chosen) void search(() => chosen);
        }}
      >
        <SelectField
          label={t('service')}
          value={service}
          onChange={(event) => {
            setService(event.target.value);
            reset();
          }}
        >
          <option value="">{t('allServices')}</option>
          {SERVICE_TYPES.map((s) => (
            <option key={s} value={s}>
              {t(`services.${s}`)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('town')}
          value={town}
          required
          onChange={(event) => {
            setTown(TOWNS.find((x) => x.id === event.target.value)?.id ?? '');
            reset();
          }}
        >
          <option value="" disabled>
            {t('chooseTown')}
          </option>
          {TOWNS.map((x) => (
            <option key={x.id} value={x.id}>
              {t(`towns.${x.id}`)}
            </option>
          ))}
        </SelectField>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} aria-busy={busy} className={buttonClass()}>
            {t('search')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setAsking(true)}
            className={buttonClass('secondary')}
          >
            {t('useLocation')}
          </button>
        </div>
      </form>

      {asking ? (
        <section className="space-y-3 rounded-2xl border border-brand-600 p-4">
          <h2 className="text-lg font-semibold">{t('consent.title')}</h2>
          <p>{t('consent.web')}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setAsking(false);
                void search(approximatePosition);
              }}
              className={buttonClass()}
            >
              {t('consent.accept')}
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              className={buttonClass('secondary')}
            >
              {t('consent.refuse')}
            </button>
          </div>
        </section>
      ) : null}

      {busy ? <FormMessage tone="info">{t('searching')}</FormMessage> : null}
      {locationFailed ? <FormMessage tone="error">{t('locationFailed')}</FormMessage> : null}
      {result && 'failed' in result ? (
        <FormMessage tone="error">{t('searchFailed')}</FormMessage>
      ) : null}
      {result && 'facilities' in result ? (
        <>
          <FormMessage tone="info">{t('callFirst')}</FormMessage>
          {result.facilities.length === 0 ? (
            <p>{t('web.empty', { km: SEARCH_RADIUS_KM })}</p>
          ) : (
            <ul className="space-y-4">
              {result.facilities.map((f) => (
                <FacilityCard key={f.id} facility={f} />
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
