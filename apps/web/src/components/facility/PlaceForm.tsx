'use client';

import { DAYS } from '@jorapha/domain';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Field } from '@/components/auth/FormParts';
import { ActionForm } from '@/components/ui/ActionForm';
import { buttonClass } from '@/components/ui/Button';
import { proposePlaceChange } from '@/lib/facility/actions';
import {
  DAY_MODES,
  type DayForm,
  type DayMode,
  dayFromHours,
  type FacilityPlace,
} from '@/lib/facility/profile';

const box =
  'block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';

export function DayRow({ day, initial }: { day: (typeof DAYS)[number]; initial: DayForm }) {
  const t = useTranslations('places.form');
  const td = useTranslations('directory.days');
  const [mode, setMode] = useState<DayMode | ''>(initial.mode);
  const time = (name: keyof DayForm, label: string, required: boolean) => (
    <label className="block text-xs font-medium text-ink-600">
      {label}
      <input
        type="time"
        name={`${day}.${name}`}
        required={required}
        defaultValue={initial[name]}
        className={`${box} mt-1`}
      />
    </label>
  );
  return (
    <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3">
      <legend className="px-1 text-sm font-semibold text-ink-900">{td(day)}</legend>
      <select
        name={`${day}.mode`}
        required
        value={mode}
        aria-label={t('dayMode', { day: td(day) })}
        onChange={(e) => setMode(e.target.value as DayMode)}
        className={box}
      >
        <option value="" disabled>
          {t('choose')}
        </option>
        {DAY_MODES.map((m) => (
          <option key={m} value={m}>
            {t(`modes.${m}`)}
          </option>
        ))}
      </select>
      {mode === 'open' ? (
        <div className="grid grid-cols-2 gap-2">
          {time('from', t('opens'), true)}
          {time('to', t('closes'), true)}
          {time('from2', t('opensAgain'), false)}
          {time('to2', t('closesAgain'), false)}
        </div>
      ) : null}
    </fieldset>
  );
}

/** Latitude and longitude, typed or read from this device. `lat` and `lng`: the position known today, if any. */
export function PositionFields({
  hint,
  required = false,
  ...now
}: {
  hint: string;
  required?: boolean;
  lat?: number | null;
  lng?: number | null;
}) {
  const t = useTranslations('places.form');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [where, setWhere] = useState<'idle' | 'busy' | 'failed' | 'vague' | 'done'>('idle');

  const locate = () => {
    if (!('geolocation' in navigator)) return setWhere('failed');
    setWhere('busy');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        // A facility's position must be precise: a rough one would send patients to the wrong place.
        if (coords.accuracy > 100) return setWhere('vague');
        setLat(coords.latitude.toFixed(5));
        setLng(coords.longitude.toFixed(5));
        setWhere('done');
      },
      () => setWhere('failed'),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  };

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-ink-900">{t('position')}</legend>
      <p className="text-sm text-ink-600">{hint}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t('lat')}
          name="lat"
          required={required}
          inputMode="decimal"
          value={lat}
          onChange={(e) => setLat(e.target.value)}
          placeholder={String(now.lat ?? '')}
        />
        <Field
          label={t('lng')}
          name="lng"
          required={required}
          inputMode="decimal"
          value={lng}
          onChange={(e) => setLng(e.target.value)}
          placeholder={String(now.lng ?? '')}
        />
      </div>
      <button
        type="button"
        onClick={locate}
        disabled={where === 'busy'}
        className={buttonClass('secondary')}
      >
        {t(where === 'busy' ? 'locating' : 'locate')}
      </button>
      {where === 'failed' || where === 'vague' || where === 'done' ? (
        <p role="status" className="text-sm text-ink-700">
          {t(`located.${where}`)}
        </p>
      ) : null}
    </fieldset>
  );
}

/** The whole set of details as the facility declares them today. Nothing changes before a platform admin checks it. */
export function PlaceForm({
  place,
  errors,
}: {
  place: FacilityPlace;
  errors: Record<string, string>;
}) {
  const t = useTranslations('places.form');

  return (
    <ActionForm
      action={proposePlaceChange}
      errors={errors}
      idField="changeId"
      hidden={{ placeId: place.id, version: place.version }}
      submitLabel={t('submit')}
      doneMessage={t('sent')}
      infos={{ nobodyTold: t('nobodyTold') }}
      className="space-y-5 border-t border-slate-200/70 p-4"
    >
      <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900">{t('intro')}</p>
      <Field
        label={t('phone')}
        hint={t('phoneHint')}
        name="phone"
        type="tel"
        autoComplete="off"
        required
        maxLength={30}
        defaultValue={place.phone ?? ''}
      />
      <Field
        label={t('address')}
        hint={t('addressHint')}
        name="address"
        required
        minLength={3}
        maxLength={300}
        defaultValue={place.address ?? ''}
      />
      <Field
        label={t('town')}
        name="town"
        required
        minLength={2}
        maxLength={100}
        defaultValue={place.town ?? ''}
      />
      <PositionFields hint={t('positionHint')} lat={place.lat} lng={place.lng} />
      <div className="space-y-2">
        <p className="text-sm font-semibold text-ink-900">{t('hours')}</p>
        <p className="text-sm text-ink-600">{t('hoursHint')}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {DAYS.map((d) => (
            <DayRow key={d} day={d} initial={dayFromHours(place.hours, d)} />
          ))}
        </div>
      </div>
    </ActionForm>
  );
}
