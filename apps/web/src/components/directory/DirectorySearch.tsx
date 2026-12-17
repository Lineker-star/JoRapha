'use client';

import {
  MAX_RESULTS,
  REGIONS,
  ROUNDING_ERROR_KM,
  SEARCH_RADIUS_KM,
  SERVICE_TYPES,
  type Start,
  type TownId,
  TOWNS,
  usablePosition,
} from '@jorapha/domain';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { FormMessage } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/credentialing/buttonClass';
import { SelectField } from '@/components/credentialing/parts';
import { type DirectoryResult, searchFacilities } from '@/lib/directory/actions';

import { Icon } from '@/components/ui/Icon';

import { FacilityCard, SERVICE_ICON } from './FacilityCard';
import { FacilityMap } from './FacilityMap';

/**
 * Results must not stay on screen for hours: a place can be removed for safety, and only a new search shows it.
 * The search is never repeated by itself, because it can use the person's position.
 */
const RESULTS_MAX_AGE_MS = 10 * 60_000;

/** Where distances start: a town centre, or the person's approximate position. */
interface Origin {
  id: TownId | 'here';
  errorKm: number;
}

/** Asks the browser for an approximate position; null when refused, unavailable or too inaccurate. */
function approximatePosition(): Promise<Start | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve(
          usablePosition({
            lat: coords.latitude,
            lng: coords.longitude,
            accuracy: coords.accuracy,
          }),
        ),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 600_000 },
    );
  });
}

const townName = (id: TownId) => TOWNS.find((x) => x.id === id)?.name ?? '';
const fromLabel = (t: ReturnType<typeof useTranslations<'directory'>>, origin: Origin) =>
  origin.id === 'here' ? t('fromHere') : t('fromTown', { town: townName(origin.id) });

/**
 * Facility search: choose a town, or share an approximate position after reading what happens to it. The browser
 * is asked for a position only after the person presses the button in the explanation.
 */
export function DirectorySearch() {
  const t = useTranslations('directory');
  const tr = useTranslations('register.regions');
  const [town, setTown] = useState<TownId | ''>('');
  const [service, setService] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [result, setResult] = useState<DirectoryResult | null>(null);
  const [origin, setOrigin] = useState<Origin>({ id: 'here', errorKm: ROUNDING_ERROR_KM });
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!result) return;
    const shownAt = Date.now();
    const expire = () => {
      setResult(null);
      setExpired(true);
    };
    // A clock that was moved back must not keep the results either.
    const expireIfOld = () => {
      const age = Date.now() - shownAt;
      if (age < 0 || age >= RESULTS_MAX_AGE_MS) expire();
    };
    // Timers stop in a hidden, sleeping or restored page: the age is checked again when it comes back.
    const timer = setTimeout(expire, RESULTS_MAX_AGE_MS);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) expire();
    };
    document.addEventListener('visibilitychange', expireIfOld);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', expireIfOld);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [result]);
  // Only the latest search may show its answer.
  const attempt = useRef(0);

  // Leaving the page cancels a pending position request: its answer is never sent.
  useEffect(
    () => () => {
      attempt.current++;
    },
    [],
  );

  async function search(id: Origin['id'], where: () => Promise<Start | null> | Start) {
    const current = ++attempt.current;
    setBusy(true);
    setExpired(false);
    setResult(null);
    setLocationFailed(false);
    const position = await where();
    // The person may have chosen something else while the browser looked for a position: then it is never sent.
    if (current !== attempt.current) return;
    let answer: DirectoryResult | null = null;
    if (position) {
      try {
        answer = await searchFacilities({
          lat: position.lat,
          lng: position.lng,
          service: service || null,
        });
      } catch {
        answer = { failed: true };
      }
    }
    if (current !== attempt.current) return;
    setBusy(false);
    setLocationFailed(!position);
    if (position) setOrigin({ id, errorKm: position.errorKm });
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
    <div className="space-y-5">
      <form
        className="space-y-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-brand-100/70 sm:p-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (chosen) {
            void search(chosen.id, () => ({ ...chosen, errorKm: ROUNDING_ERROR_KM }));
          }
        }}
      >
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
          {REGIONS.map((r) => (
            <optgroup key={r} label={tr(r)}>
              {TOWNS.filter((x) => x.region === r).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </optgroup>
          ))}
        </SelectField>
        <p className="text-sm text-ink-600">{t('otherTown')}</p>
        <fieldset className="min-w-0">
          <legend className="text-sm font-bold text-ink-900">{t('service')}</legend>
          <div className="no-scrollbar -mx-5 mt-2 flex gap-2 overflow-x-auto px-5 py-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {(['', ...SERVICE_TYPES] as const).map((x) => (
              <label
                key={x}
                className="relative inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full bg-surface-subtle px-4 text-sm font-semibold text-ink-700 ring-1 ring-brand-100 transition has-checked:bg-brand-400 has-checked:text-brand-950 has-checked:ring-brand-400 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-700"
              >
                <input
                  type="radio"
                  name="service"
                  // Belongs to no form: without JavaScript a submit must not put a health hint in the address.
                  form=""
                  value={x}
                  checked={service === x}
                  onChange={() => {
                    setService(x);
                    reset();
                  }}
                  className="sr-only"
                />
                <Icon name={x === '' ? 'grid' : SERVICE_ICON[x]} className="h-4 w-4" />
                {x === '' ? t('allServices') : t(`services.${x}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className={`${buttonClass()} w-full gap-2 sm:w-auto`}
          >
            <Icon name="search" className="h-5 w-5" />
            {t('search')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setAsking(true)}
            className={`${buttonClass('secondary')} w-full gap-2 sm:w-auto`}
          >
            <Icon name="mapPin" className="h-5 w-5" />
            {t('useLocation')}
          </button>
        </div>
      </form>

      {asking ? (
        <section className="space-y-3 rounded-3xl bg-brand-100 p-5">
          <h2 className="text-lg font-semibold">{t('consent.title')}</h2>
          <p>{t('consent.web')}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => {
                setAsking(false);
                void search('here', approximatePosition);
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
      {expired ? <FormMessage tone="info">{t('expired')}</FormMessage> : null}
      {locationFailed ? <FormMessage tone="error">{t('locationFailed')}</FormMessage> : null}
      {result && 'failed' in result ? (
        <FormMessage tone="error">{t('searchFailed')}</FormMessage>
      ) : null}
      {result && 'unavailable' in result ? (
        <FormMessage tone="error">{t('unavailable')}</FormMessage>
      ) : null}
      {result && 'limited' in result ? (
        <FormMessage tone="error">{t('tooManySearches')}</FormMessage>
      ) : null}
      {result && 'facilities' in result ? (
        <>
          <FormMessage tone="info">{t('callFirst')}</FormMessage>
          {result.facilities.length === 0 ? (
            <p>
              {t('web.empty', {
                km: SEARCH_RADIUS_KM,
                from: fromLabel(t, origin),
              })}
            </p>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {result.facilities.slice(0, MAX_RESULTS).map((f) => (
                <FacilityCard
                  key={f.id}
                  facility={f}
                  from={fromLabel(t, origin)}
                  errorKm={origin.errorKm}
                  now={result.now}
                />
              ))}
            </ul>
          )}
          {result.facilities.some((f) => f.lat !== undefined) ? (
            <p className="text-sm text-ink-600">{t('web.directionsNote')}</p>
          ) : null}
          <FacilityMap facilities={result.facilities.slice(0, MAX_RESULTS)} />
          {result.facilities.length > MAX_RESULTS ? (
            <p>{t('web.more', { count: MAX_RESULTS })}</p>
          ) : null}
          {service ? (
            <div className="space-y-3">
              <p>{t('filterNotice')}</p>
              <button
                type="button"
                className={buttonClass('secondary')}
                onClick={() => {
                  setService('');
                  reset();
                }}
              >
                {t('allServices')}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
