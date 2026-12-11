'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Field } from '@/components/auth/FormParts';
import { proposeAvailability } from '@/lib/scheduling/actions';
import { CHANNELS, SLOT_MINUTES, WEEKDAYS } from '@/lib/scheduling/rules';

import { SchedForm } from './SchedForm';

const select =
  'mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';

export interface RoleChoice {
  id: string;
  label: string;
  locations: { id: string; name: string }[];
}

/** Weekly hours for one workplace. In person needs a place and may have a price; remote channels are free. */
export function AvailabilityForm({ roles, today }: { roles: RoleChoice[]; today: string }) {
  const t = useTranslations('scheduling.availability');
  const tc = useTranslations('scheduling');
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '');
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>('in_person');
  const role = roles.find((r) => r.id === roleId);

  return (
    <SchedForm
      action={proposeAvailability}
      submitLabel={t('submit')}
      ids={['ruleId']}
      doneMessage={t('sent')}
      className="grid gap-4 sm:grid-cols-2"
    >
      <label className="block sm:col-span-2">
        <span className="text-sm font-medium">{t('workplace')}</span>
        <select
          name="roleId"
          value={roleId}
          onChange={(e) => setRoleId(e.target.value)}
          className={select}
        >
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-medium">{t('channel')}</span>
        <select
          name="channel"
          value={channel}
          onChange={(e) => setChannel(e.target.value as (typeof CHANNELS)[number])}
          className={select}
        >
          {CHANNELS.map((c) => (
            <option key={c} value={c}>
              {tc(`channel.${c}`)}
            </option>
          ))}
        </select>
      </label>
      {channel === 'in_person' ? (
        <label className="block">
          <span className="text-sm font-medium">{t('place')}</span>
          <select name="locationId" required className={select}>
            {(role?.locations ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="self-end rounded-lg bg-brand-50 px-3 py-3 text-sm text-brand-900">
          {t('remoteFree')}
        </p>
      )}
      <label className="block">
        <span className="text-sm font-medium">{t('weekday')}</span>
        <select name="weekday" className={select} defaultValue="1">
          {WEEKDAYS.map((d) => (
            <option key={d} value={d}>
              {tc(`weekday.${d}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-medium">{t('slotMinutes')}</span>
        <select name="slotMinutes" className={select} defaultValue="30">
          {SLOT_MINUTES.map((m) => (
            <option key={m} value={m}>
              {t('minutes', { count: m })}
            </option>
          ))}
        </select>
      </label>
      <Field label={t('start')} name="start" type="time" required defaultValue="08:00" />
      <Field label={t('end')} name="end" type="time" required defaultValue="12:00" />
      {channel === 'in_person' ? (
        <Field
          label={t('price')}
          name="price"
          type="number"
          min={1}
          max={1000000}
          step={1}
          inputMode="numeric"
          hint={t('priceHint')}
        />
      ) : null}
      <Field
        label={t('validFrom')}
        name="validFrom"
        type="date"
        required
        min={today}
        defaultValue={today}
      />
      <Field label={t('validTo')} name="validTo" type="date" min={today} hint={t('validToHint')} />
      <p className="text-sm text-ink-600 sm:col-span-2">{t('approvalNote')}</p>
    </SchedForm>
  );
}
