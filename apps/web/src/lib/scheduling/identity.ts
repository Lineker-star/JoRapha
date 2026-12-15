import 'server-only';

import { getFormatter, getTranslations } from 'next-intl/server';

import { birthLabel } from '@/lib/registration/birth';

/** The patient identifiers that api.clinician_appointments returns with each visit (0048). */
export interface PatientIdentityRow {
  patient_birth_date?: string | null;
  patient_birth_precision?: string | null;
  patient_sex?: string | null;
  patient_jorapha_id?: string | null;
}

const SEXES = new Set(['female', 'male', 'other', 'unknown']);

/**
 * One line with the birth date (only as precise as recorded), sex and JoRapha ID, so the clinician can confirm the
 * right patient with two identifiers besides the name.
 */
export async function patientIdentityLine(row: PatientIdentityRow): Promise<string> {
  const tr = await getTranslations('registration');
  const tc = await getTranslations('clinical');
  const format = await getFormatter();
  const born = birthLabel(row.patient_birth_date, row.patient_birth_precision, (d, o) =>
    format.dateTime(d, o),
  );
  const sex = row.patient_sex && SEXES.has(row.patient_sex) ? row.patient_sex : 'unknown';
  return [
    tr(born.key, born.values),
    tr(`sex.${sex as 'female' | 'male' | 'other' | 'unknown'}`),
    tr('profile.joraphaId', { id: row.patient_jorapha_id ?? tc('banner.noId') }),
  ].join(' · ');
}
