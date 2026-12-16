'use client';

import { DAYS, FACILITY_TYPES, SERVICE_TYPES } from '@jorapha/domain';
import { useTranslations } from 'next-intl';

import { Field } from '@/components/auth/FormParts';
import { SelectField } from '@/components/support/Fields';
import { ActionForm } from '@/components/ui/ActionForm';
import { dayFromHours } from '@/lib/facility/profile';
import { OWNERSHIPS, REGIONS } from '@/lib/facility/registration';
import { applyFacility } from '@/lib/facility/registrationActions';

import { DayRow, PositionFields } from './PlaceForm';

const step = 'space-y-4 rounded-3xl border border-brand-100 bg-white p-5 shadow-card sm:p-6';
const title = 'text-xl font-semibold text-brand-950';

/** One facility and one place. Nothing is public and no access is given before a platform admin has checked it. */
export function RegisterFacilityForm({ errors }: { errors: Record<string, string> }) {
  const t = useTranslations('register.form');
  const tp = useTranslations('places.form');
  const td = useTranslations('directory');
  const tr = useTranslations('register');
  return (
    <ActionForm
      action={applyFacility}
      errors={errors}
      idField="applicationId"
      submitLabel={t('submit')}
      doneMessage={t('sent')}
      infos={{ nobodyTold: t('nobodyTold') }}
      className="space-y-5"
    >
      <section aria-labelledby="step-facility" className={step}>
        <h2 id="step-facility" className={title}>
          {t('facility')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t('kind')}
            name="kind"
            placeholder={t('choose')}
            options={FACILITY_TYPES.map((k) => ({ value: k, label: td(`types.${k}`) }))}
          />
          <SelectField
            label={t('ownership')}
            name="ownership"
            placeholder={t('choose')}
            options={OWNERSHIPS.map((o) => ({ value: o, label: tr(`ownerships.${o}`) }))}
          />
        </div>
        <Field label={t('name')} name="name" required minLength={2} maxLength={200} />
        <Field
          label={t('licence')}
          hint={t('licenceHint')}
          name="licence"
          required
          minLength={2}
          maxLength={100}
          autoComplete="off"
        />
        <Field
          label={tp('phone')}
          hint={t('phoneHint')}
          name="phone"
          type="tel"
          required
          maxLength={30}
          autoComplete="off"
        />
        <fieldset>
          <legend className="text-sm font-semibold text-ink-900">{t('services')}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {SERVICE_TYPES.map((s) => (
              <label
                key={s}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3 has-checked:border-brand-600 has-checked:bg-brand-50"
              >
                <input type="checkbox" name="services" value={s} className="h-5 w-5" />
                {td(`services.${s}`)}
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section aria-labelledby="step-where" className={step}>
        <h2 id="step-where" className={title}>
          {t('where')}
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t('region')}
            name="region"
            placeholder={t('choose')}
            options={REGIONS.map((r) => ({ value: r, label: tr(`regions.${r}`) }))}
          />
          <Field label={tp('town')} name="town" required minLength={2} maxLength={100} />
        </div>
        <Field
          label={tp('address')}
          hint={tp('addressHint')}
          name="address"
          required
          minLength={3}
          maxLength={300}
        />
        <PositionFields hint={t('positionHint')} required />
      </section>

      <section aria-labelledby="step-hours" className={step}>
        <h2 id="step-hours" className={title}>
          {t('hours')}
        </h2>
        <p className="text-sm text-ink-600">{tp('hoursHint')}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {DAYS.map((d) => (
            <DayRow key={d} day={d} initial={dayFromHours(null, d)} />
          ))}
        </div>
      </section>

      <section aria-labelledby="step-you" className={step}>
        <h2 id="step-you" className={title}>
          {t('you')}
        </h2>
        <p className="text-sm text-ink-600">{t('youHint')}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('contactName')}
            name="contactName"
            required
            minLength={2}
            maxLength={200}
            autoComplete="name"
          />
          <Field
            label={t('contactRole')}
            name="contactRole"
            required
            minLength={2}
            maxLength={100}
          />
        </div>
      </section>
    </ActionForm>
  );
}
