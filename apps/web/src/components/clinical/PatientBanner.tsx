import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Icon } from '@/components/ui/Icon';
import { ageInYears, ageIsApproximate, type Chart, codeText } from '@/lib/clinical/rules';
import { birthLabel } from '@/lib/registration/birth';

const SEXES = new Set(['female', 'male', 'other', 'unknown']);

/**
 * Wrong-patient protection: name, age, sex, birth date (at its precision) and JoRapha ID on every clinical screen,
 * kept at the top while scrolling.
 */
export async function PatientBanner({
  patient,
  allergies,
}: {
  patient: Chart['patient'];
  /** When given, the allergy line stays in view with the banner (clinician screens). */
  allergies?: Chart['allergies'] | undefined;
}) {
  const t = await getTranslations('clinical');
  const locale = await getLocale();
  const tr = await getTranslations('registration');
  const format = await getFormatter();
  const age = ageInYears(patient.birth_date, patient.birth_date_precision);
  const born = birthLabel(patient.birth_date, patient.birth_date_precision, (d, o) =>
    format.dateTime(d, o),
  );
  const sex = patient.sex && SEXES.has(patient.sex) ? patient.sex : 'unknown';
  const name = [patient.family_name?.toUpperCase(), patient.given_names].filter(Boolean).join(' ');

  return (
    <section
      aria-label={t('banner.label')}
      className="sticky top-16 z-20 border-b border-brand-800 bg-brand-900 text-white shadow-lift"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3">
        <p className="flex items-center gap-2 text-lg font-bold" data-testid="patient-name">
          <Icon name="user" className="h-5 w-5" />
          {name || t('banner.noName')}
        </p>
        <p className="text-sm">
          {age === null
            ? t('banner.ageUnknown')
            : ageIsApproximate(patient.birth_date_precision)
              ? t('banner.ageAbout', { age })
              : t('banner.age', { age })}
        </p>
        <p className="text-sm">{tr(`sex.${sex as 'female' | 'male' | 'other' | 'unknown'}`)}</p>
        <p className="text-sm">{tr(born.key, born.values)}</p>
        <p className="font-mono text-sm">
          {tr('profile.joraphaId', { id: patient.jorapha_id ?? t('banner.noId') })}
        </p>
      </div>
      {allergies ? (
        <p
          className="bg-red-700 px-4 py-2 text-center text-sm font-semibold text-white"
          data-testid="allergy-strip"
        >
          {allergies.length === 0
            ? t('banner.noAllergies')
            : t('banner.allergies', {
                list: allergies.map((a) => codeText(a.code, locale)).join(', '),
              })}
        </p>
      ) : null}
    </section>
  );
}
