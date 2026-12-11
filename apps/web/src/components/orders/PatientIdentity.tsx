import { getFormatter, getTranslations } from 'next-intl/server';

import { ageLabel } from '@/lib/clinical/rules';
import { birthLabel } from '@/lib/registration/birth';

const SEXES = new Set(['female', 'male', 'other', 'unknown']);

interface Person {
  family_name: string | null;
  given_names: string | null;
  birth_date: string | null;
  birth_date_precision: string | null;
  sex: string | null;
  jorapha_id: string | null;
}

/**
 * Who the patient is, the same way as the clinical banner: FAMILY name and given names, age, sex, birth date at its
 * precision (never an estimated year shown as an exact date) and JoRapha ID. Used on referral cards and on paper.
 */
export async function PatientIdentity({
  person,
  className = '',
}: {
  person: Person;
  className?: string;
}) {
  const t = await getTranslations('clinical');
  const tr = await getTranslations('registration');
  const format = await getFormatter();
  const age = ageLabel(person.birth_date, person.birth_date_precision);
  const born = birthLabel(person.birth_date, person.birth_date_precision, (d, o) =>
    format.dateTime(d, o),
  );
  const sex = person.sex && SEXES.has(person.sex) ? person.sex : 'unknown';
  const name = [person.family_name?.toUpperCase(), person.given_names].filter(Boolean).join(' ');
  return (
    <div className={className}>
      <p className="text-lg font-bold text-ink-900">{name || t('banner.noName')}</p>
      <p className="text-sm text-ink-800">
        {age.unit === 'unknown'
          ? t('banner.ageUnknown')
          : t(`banner.${age.unit}`, { age: age.value, about: age.approximate ? 'yes' : 'no' })}
        {' · '}
        {tr(`sex.${sex as 'female' | 'male' | 'other' | 'unknown'}`)}
        {' · '}
        {tr(born.key, born.values)}
        {' · '}
        <span className="font-mono">
          {tr('profile.joraphaId', { id: person.jorapha_id ?? t('banner.noId') })}
        </span>
      </p>
    </div>
  );
}
